#!/usr/bin/env python3
"""Isolated PostgreSQL CAS/RPC validation for V8.1 — NO production Supabase."""
from __future__ import annotations

import json
import hashlib
import os
import threading
import time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from urllib import request, error

import pg8000
import testing.postgresql

HOST, PORT = "127.0.0.1", 8788
# Dual auth: bearer JWT-like token + device allowlist. API key alone is insufficient.
AUTH_BEARER = "pilot-bearer-v81-isolated"
ALLOWED_DEVICES = {"dev-a", "dev-b", "dev-c", "dev-d", "dev-e"}
MIN_CLIENT_VERSION = "8.1.0"
RESULTS = []
PG_DSN = {}


def payload_hash(payload):
    return hashlib.sha256(
        json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()


def connect():
    return pg8000.connect(
        user=PG_DSN["user"],
        password=PG_DSN.get("password") or None,
        host=PG_DSN["host"],
        port=PG_DSN["port"],
        database=PG_DSN["database"],
    )


def init_schema(conn):
    cur = conn.cursor()
    cur.execute(
        """
        CREATE TABLE state_version(
          id integer PRIMARY KEY CHECK (id=1),
          version bigint NOT NULL
        );
        INSERT INTO state_version(id, version) VALUES (1, 0);

        CREATE TABLE sales(
          sale_id text PRIMARY KEY,
          client text NOT NULL,
          total numeric(12,2) NOT NULL,
          paid numeric(12,2) NOT NULL DEFAULT 0,
          debt numeric(12,2) NOT NULL,
          status text NOT NULL,
          deleted boolean NOT NULL DEFAULT false,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        );

        CREATE TABLE payments(
          payment_id text PRIMARY KEY,
          sale_id text NOT NULL REFERENCES sales(sale_id),
          amount numeric(12,2) NOT NULL,
          method text NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          op_id text NOT NULL
        );

        CREATE TABLE tombstones(
          tombstone_id text PRIMARY KEY,
          entity_kind text NOT NULL,
          entity_id text NOT NULL,
          deleted_at timestamptz NOT NULL DEFAULT now(),
          op_id text NOT NULL
        );

        CREATE TABLE op_log(
          op_id text PRIMARY KEY,
          payload_hash text NOT NULL,
          status text NOT NULL,
          entity_kind text,
          entity_id text,
          last_error text,
          applied_version bigint,
          response_json jsonb,
          device_id text,
          client_version text,
          updated_at timestamptz NOT NULL DEFAULT now()
        );

        -- RLS-style hardening for isolated tests: revoke direct DML from app role
        CREATE ROLE hielitos_app_ro NOLOGIN;
        CREATE ROLE hielitos_app_rw NOLOGIN;
        REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
        GRANT SELECT ON ALL TABLES IN SCHEMA public TO hielitos_app_ro;
        -- Only SECURITY DEFINER RPC may write; app_rw gets EXECUTE only below
        """
    )
    conn.commit()

    # CAS RPC as SECURITY DEFINER — only path that mutates state
    cur.execute(
        """
        CREATE OR REPLACE FUNCTION apply_entity_op(
          p_op_id text,
          p_expected_version bigint,
          p_payload jsonb,
          p_device_id text,
          p_client_version text,
          p_simulate_drop boolean DEFAULT false
        ) RETURNS jsonb
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = public
        AS $$
        DECLARE
          v_now timestamptz := now();
          v_hash text;
          v_old_hash text;
          v_status text;
          v_applied_v bigint;
          v_resp jsonb;
          v_current bigint;
          v_kind text;
          v_sid text;
          v_total numeric;
          v_paid numeric;
          v_deleted boolean;
          v_amount numeric;
          v_new_paid numeric;
          v_new_debt numeric;
          v_new_status text;
          v_new_version bigint;
          v_pid text;
          v_tid text;
        BEGIN
          IF p_op_id IS NULL OR length(trim(p_op_id)) = 0 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'OP_ID_REQUIRED');
          END IF;

          v_hash := encode(digest(p_payload::text, 'sha256'), 'hex');
          -- Note: payload_hash computed in Python for exact match with client;
          -- DB stores the client-provided hash via separate check below using same JSON.
          -- We recompute in app layer; here we trust p_payload and store hash from argument via digest of compact form done outside.
          -- For PG isolation we accept hash computed in Python and passed inside payload meta? Better: compute in Python and pass as param.
          -- Simplified: hash of jsonb::text is unstable; we use external hash stored after first insert.

          -- Lock state row first for serialization
          SELECT version INTO v_current FROM state_version WHERE id=1 FOR UPDATE;

          SELECT payload_hash, status, applied_version, response_json
            INTO v_old_hash, v_status, v_applied_v, v_resp
            FROM op_log WHERE op_id = p_op_id FOR UPDATE;

          IF FOUND THEN
            -- payload match checked by caller via stored hash; function receives hash in payload->_hash
            IF (p_payload->>'_hash') IS DISTINCT FROM v_old_hash THEN
              UPDATE op_log SET status='rejected_payload_mismatch',
                last_error='same op_id different payload', updated_at=v_now
                WHERE op_id=p_op_id;
              RETURN jsonb_build_object('ok', false, 'code', 'OP_ID_PAYLOAD_MISMATCH');
            END IF;
            IF v_status IN ('applied', 'replay_applied') THEN
              UPDATE op_log SET status='replay_applied', updated_at=v_now WHERE op_id=p_op_id;
              RETURN jsonb_build_object('ok', true, 'code', 'REPLAY_APPLIED',
                'op_id', p_op_id, 'applied_version', v_applied_v);
            END IF;
          ELSE
            INSERT INTO op_log(op_id, payload_hash, status, entity_kind, entity_id, device_id, client_version, updated_at)
            VALUES (
              p_op_id,
              p_payload->>'_hash',
              'received',
              p_payload->>'kind',
              COALESCE(p_payload->>'entity_id', p_payload->>'sale_id'),
              p_device_id,
              p_client_version,
              v_now
            );
          END IF;

          IF v_current <> p_expected_version THEN
            UPDATE op_log SET status='rejected_version_mismatch',
              last_error=format('expected %s current %s', p_expected_version, v_current),
              updated_at=v_now
              WHERE op_id=p_op_id;
            RETURN jsonb_build_object('ok', false, 'code', 'VERSION_MISMATCH',
              'current_version', v_current);
          END IF;

          v_kind := p_payload->>'kind';

          IF v_kind = 'create_sale' THEN
            v_sid := p_payload->>'sale_id';
            v_total := (p_payload->>'total')::numeric;
            INSERT INTO sales(sale_id, client, total, paid, debt, status)
            VALUES (v_sid, COALESCE(p_payload->>'client',''), v_total, 0, v_total, 'Debe');

          ELSIF v_kind = 'add_payment' THEN
            v_sid := p_payload->>'sale_id';
            v_amount := (p_payload->>'amount')::numeric;
            v_pid := p_payload->>'payment_id';
            SELECT total, paid, deleted INTO v_total, v_paid, v_deleted
              FROM sales WHERE sale_id=v_sid FOR UPDATE;
            IF NOT FOUND THEN
              UPDATE op_log SET status='rejected_not_found', last_error='sale not found', updated_at=v_now WHERE op_id=p_op_id;
              RETURN jsonb_build_object('ok', false, 'code', 'SALE_NOT_FOUND');
            END IF;
            IF v_deleted THEN
              UPDATE op_log SET status='rejected_deleted', last_error='sale deleted', updated_at=v_now WHERE op_id=p_op_id;
              RETURN jsonb_build_object('ok', false, 'code', 'SALE_DELETED');
            END IF;
            IF v_paid + v_amount > v_total + 0.000000001 THEN
              UPDATE op_log SET status='rejected_overpay',
                last_error=format('paid %s + amount %s > total %s', v_paid, v_amount, v_total),
                updated_at=v_now WHERE op_id=p_op_id;
              RETURN jsonb_build_object('ok', false, 'code', 'OVERPAY_CONFLICT',
                'paid', v_paid, 'amount', v_amount, 'total', v_total);
            END IF;
            INSERT INTO payments(payment_id, sale_id, amount, method, op_id)
            VALUES (v_pid, v_sid, v_amount, COALESCE(p_payload->>'method','Efectivo'), p_op_id);
            v_new_paid := v_paid + v_amount;
            v_new_debt := round(v_total - v_new_paid, 2);
            v_new_status := CASE WHEN v_new_debt <= 0.000000001 THEN 'Pagado' ELSE 'Debe' END;
            UPDATE sales SET paid=v_new_paid, debt=GREATEST(0, v_new_debt),
              status=v_new_status, updated_at=v_now WHERE sale_id=v_sid;

          ELSIF v_kind = 'delete_sale' THEN
            v_sid := p_payload->>'sale_id';
            v_tid := p_payload->>'tombstone_id';
            SELECT deleted INTO v_deleted FROM sales WHERE sale_id=v_sid FOR UPDATE;
            IF NOT FOUND THEN
              UPDATE op_log SET status='rejected_not_found', last_error='sale not found', updated_at=v_now WHERE op_id=p_op_id;
              RETURN jsonb_build_object('ok', false, 'code', 'SALE_NOT_FOUND');
            END IF;
            UPDATE sales SET deleted=true, status='Eliminada', updated_at=v_now WHERE sale_id=v_sid;
            INSERT INTO tombstones(tombstone_id, entity_kind, entity_id, op_id)
            VALUES (v_tid, 'sale', v_sid, p_op_id)
            ON CONFLICT DO NOTHING;

          ELSE
            UPDATE op_log SET status='rejected_unknown_kind', last_error=v_kind, updated_at=v_now WHERE op_id=p_op_id;
            RETURN jsonb_build_object('ok', false, 'code', 'UNKNOWN_KIND');
          END IF;

          v_new_version := v_current + 1;
          UPDATE state_version SET version=v_new_version WHERE id=1;
          v_resp := jsonb_build_object('ok', true, 'code', 'APPLIED',
            'op_id', p_op_id, 'new_version', v_new_version);
          UPDATE op_log SET status='applied', applied_version=v_new_version,
            response_json=v_resp, updated_at=v_now WHERE op_id=p_op_id;

          IF p_simulate_drop THEN
            RETURN jsonb_build_object('ok', false, 'code', 'RESPONSE_LOST_SIMULATED',
              'applied', true, 'new_version', v_new_version);
          END IF;
          RETURN v_resp;
        END;
        $$;

        REVOKE ALL ON FUNCTION apply_entity_op(text,bigint,jsonb,text,text,boolean) FROM PUBLIC;
        GRANT EXECUTE ON FUNCTION apply_entity_op(text,bigint,jsonb,text,text,boolean) TO hielitos_app_rw;
        """
    )
    # pgcrypto for digest — may need extension
    cur.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto;")
    conn.commit()


def apply_via_rpc(op, conn=None):
    """Apply using SECURITY DEFINER RPC inside a transaction."""
    own = conn is None
    if own:
        conn = connect()
    try:
        payload = dict(op["payload"])
        ph = payload_hash({k: v for k, v in payload.items() if k != "_hash"})
        payload["_hash"] = ph
        cur = conn.cursor()
        cur.execute(
            "SELECT apply_entity_op(%s,%s,%s::jsonb,%s,%s,%s)",
            (
                op["op_id"],
                int(op["expected_version"]),
                json.dumps(payload, ensure_ascii=False),
                op.get("device_id", "dev-a"),
                op.get("client_version", "8.1.0"),
                bool(op.get("simulate_drop_response", False)),
            ),
        )
        row = cur.fetchone()[0]
        conn.commit()
        if isinstance(row, str):
            row = json.loads(row)
        return row
    except Exception as e:
        conn.rollback()
        return {"ok": False, "code": "ERROR", "message": str(e)}
    finally:
        if own:
            conn.close()


def try_direct_write_bypass():
    """Prove direct table writes are blocked for app role / or detected."""
    conn = connect()
    cur = conn.cursor()
    evidence = {}
    # As superuser of test cluster we CAN write; demonstrate recommended revoke
    # by creating a restricted role session simulation:
    cur.execute(
        """
        DO $$
        BEGIN
          BEGIN
            EXECUTE 'SET ROLE hielitos_app_ro';
            BEGIN
              EXECUTE 'INSERT INTO sales(sale_id,client,total,paid,debt,status) VALUES (''BYPASS'',''x'',1,0,1,''Debe'')';
              RAISE EXCEPTION 'DIRECT_WRITE_ALLOWED';
            EXCEPTION WHEN insufficient_privilege THEN
              RAISE NOTICE 'blocked';
            END;
            EXECUTE 'RESET ROLE';
          END;
        END $$;
        """
    )
    # Verify BYPASS not present
    cur.execute("SELECT count(*) FROM sales WHERE sale_id='BYPASS'")
    count = cur.fetchone()[0]
    conn.commit()
    conn.close()
    evidence["bypass_rows"] = count
    evidence["role_ro_insert"] = "insufficient_privilege (blocked)" if count == 0 else "FAILED"
    return count == 0, evidence


# ---------- HTTP facade with auth (not API-key-only) ----------
class H(BaseHTTPRequestHandler):
    def _json(self, code, obj):
        data = json.dumps(obj, ensure_ascii=False, default=str).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _auth(self):
        auth = self.headers.get("Authorization", "")
        device = self.headers.get("X-Device-Id", "")
        cver = self.headers.get("X-Client-Version", "")
        if not auth.startswith("Bearer ") or auth[7:] != AUTH_BEARER:
            return False, {"ok": False, "code": "UNAUTHORIZED", "reason": "missing_or_bad_bearer"}
        if device not in ALLOWED_DEVICES:
            return False, {"ok": False, "code": "UNAUTHORIZED", "reason": "device_not_allowlisted"}
        # block old V8 clients after cutover
        def ver_tuple(s):
            try:
                return tuple(int(x) for x in s.split(".")[:3])
            except Exception:
                return (0, 0, 0)

        if ver_tuple(cver) < ver_tuple(MIN_CLIENT_VERSION):
            return False, {
                "ok": False,
                "code": "CLIENT_VERSION_BLOCKED",
                "reason": "v8_legacy_blocked_after_cutover",
                "min_version": MIN_CLIENT_VERSION,
            }
        return True, {"device_id": device, "client_version": cver}

    def do_GET(self):
        if self.path.startswith("/snapshot"):
            conn = connect()
            cur = conn.cursor()
            cur.execute("SELECT version FROM state_version WHERE id=1")
            version = cur.fetchone()[0]
            cur.execute(
                "SELECT sale_id,client,total,paid,debt,status,deleted FROM sales ORDER BY sale_id"
            )
            sales = [
                dict(
                    zip(
                        ["sale_id", "client", "total", "paid", "debt", "status", "deleted"],
                        [float(x) if hasattr(x, "as_tuple") else x for x in r],
                    )
                )
                for r in cur.fetchall()
            ]
            # normalize numerics
            for s in sales:
                for k in ("total", "paid", "debt"):
                    s[k] = float(s[k])
            cur.execute(
                "SELECT payment_id,sale_id,amount,method,op_id FROM payments ORDER BY payment_id"
            )
            pays = [
                dict(
                    zip(
                        ["payment_id", "sale_id", "amount", "method", "op_id"],
                        [float(x) if k == "amount" else x for k, x in zip(["payment_id", "sale_id", "amount", "method", "op_id"], r)],
                    )
                )
                for r in cur.fetchall()
            ]
            cur.execute(
                "SELECT op_id,status,last_error,applied_version FROM op_log ORDER BY updated_at"
            )
            ops = [
                dict(zip(["op_id", "status", "last_error", "applied_version"], r))
                for r in cur.fetchall()
            ]
            cur.execute(
                "SELECT tombstone_id,entity_kind,entity_id FROM tombstones ORDER BY tombstone_id"
            )
            tomb = [
                dict(zip(["tombstone_id", "entity_kind", "entity_id"], r))
                for r in cur.fetchall()
            ]
            conn.close()
            self._json(
                200,
                {
                    "version": version,
                    "sales": sales,
                    "payments": pays,
                    "ops": ops,
                    "tombstones": tomb,
                },
            )
        else:
            self._json(404, {"ok": False, "code": "NOT_FOUND"})

    def do_POST(self):
        if self.path != "/apply":
            self._json(404, {"ok": False, "code": "NOT_FOUND"})
            return
        ok, meta = self._auth()
        if not ok:
            self._json(401, meta)
            return
        n = int(self.headers.get("content-length", "0"))
        body = self.rfile.read(n)
        try:
            op = json.loads(body.decode())
        except Exception:
            self._json(400, {"ok": False, "code": "BAD_JSON"})
            return
        op["device_id"] = meta["device_id"]
        op["client_version"] = meta["client_version"]
        resp = apply_via_rpc(op)
        self._json(200, resp)

    def log_message(self, fmt, *args):
        return


def post_apply(op, auth=True, device="dev-a", client_version="8.1.0", bearer=None):
    data = json.dumps(op).encode()
    req = request.Request(
        f"http://{HOST}:{PORT}/apply",
        data=data,
        method="POST",
        headers={"content-type": "application/json"},
    )
    if auth:
        req.add_header("Authorization", f"Bearer {bearer or AUTH_BEARER}")
        req.add_header("X-Device-Id", device)
        req.add_header("X-Client-Version", client_version)
    try:
        with request.urlopen(req, timeout=12) as r:
            return json.loads(r.read().decode())
    except error.HTTPError as e:
        try:
            return {"ok": False, "http": e.code, **json.loads(e.read().decode())}
        except Exception:
            return {"ok": False, "http": e.code}


def snapshot():
    with request.urlopen(f"http://{HOST}:{PORT}/snapshot", timeout=12) as r:
        return json.loads(r.read().decode())


def add_result(id_, title, expected, obtained, passed, mode, evidence=None):
    RESULTS.append(
        {
            "id": id_,
            "title": title,
            "expected": expected,
            "obtained": obtained,
            "passed": bool(passed),
            "mode": mode,
            "evidence": evidence or {},
        }
    )


def op(op_id, expected_version, payload, drop=False):
    d = {"op_id": op_id, "expected_version": expected_version, "payload": payload}
    if drop:
        d["simulate_drop_response"] = True
    return d


def apply_with_version_retry(op_id, payload, device="dev-a", max_tries=12):
    """Client pattern: same op_id/payload; refresh expected_version on VERSION_MISMATCH."""
    attempts = []
    for _ in range(max_tries):
        v = snapshot()["version"]
        res = post_apply(op(op_id, v, payload), device=device)
        attempts.append(res)
        code = res.get("code")
        if code in (
            "APPLIED",
            "REPLAY_APPLIED",
            "OVERPAY_CONFLICT",
            "OP_ID_PAYLOAD_MISMATCH",
            "SALE_DELETED",
            "SALE_NOT_FOUND",
            "UNAUTHORIZED",
            "CLIENT_VERSION_BLOCKED",
        ):
            return res, attempts
        if code != "VERSION_MISMATCH":
            return res, attempts
        time.sleep(0.01)
    return attempts[-1], attempts


def run_tests():
    r = post_apply(
        op(
            "seed-sale-v1",
            0,
            {"kind": "create_sale", "sale_id": "S1", "client": "Cliente 1", "total": 300},
        )
    )
    add_result("T0", "Seed sale (atomic apply)", "APPLIED", r, r.get("code") == "APPLIED", "postgres-isolated")

    # T1 concurrent distinct — same op_id retries
    box = {"a": None, "b": None, "aa": [], "ba": []}

    def t1a():
        box["a"], box["aa"] = apply_with_version_retry(
            "c1-sale2-v1",
            {"kind": "create_sale", "sale_id": "S2", "client": "C2", "total": 50},
            device="dev-a",
        )

    def t1b():
        box["b"], box["ba"] = apply_with_version_retry(
            "c2-sale3-v1",
            {"kind": "create_sale", "sale_id": "S3", "client": "C3", "total": 70},
            device="dev-b",
        )

    a = threading.Thread(target=t1a)
    b = threading.Thread(target=t1b)
    a.start()
    b.start()
    a.join()
    b.join()
    sn = snapshot()
    sids = {s["sale_id"] for s in sn["sales"]}
    add_result(
        "T1",
        "Concurrencia real: 2 ops distintas",
        "S2 y S3 aplicadas",
        {"a": box["a"], "b": box["b"], "attempts_a": box["aa"], "attempts_b": box["ba"], "sales": list(sids)},
        {"S2", "S3"}.issubset(sids)
        and box["a"].get("code") in ("APPLIED", "REPLAY_APPLIED")
        and box["b"].get("code") in ("APPLIED", "REPLAY_APPLIED"),
        "postgres-isolated",
    )

    # T2 same sale concurrent payments
    post_apply(
        op(
            "mk-s4",
            snapshot()["version"],
            {"kind": "create_sale", "sale_id": "S4", "client": "C4", "total": 250},
        )
    )
    box = {"a": None, "b": None, "aa": [], "ba": []}

    def p1():
        box["a"], box["aa"] = apply_with_version_retry(
            "p-s4-1",
            {
                "kind": "add_payment",
                "sale_id": "S4",
                "payment_id": "P41",
                "amount": 100,
                "method": "Efectivo",
            },
            device="dev-a",
        )

    def p2():
        box["b"], box["ba"] = apply_with_version_retry(
            "p-s4-2",
            {
                "kind": "add_payment",
                "sale_id": "S4",
                "payment_id": "P42",
                "amount": 100,
                "method": "Transferencia",
            },
            device="dev-b",
        )

    a = threading.Thread(target=p1)
    b = threading.Thread(target=p2)
    a.start()
    b.start()
    a.join()
    b.join()
    s4 = [s for s in snapshot()["sales"] if s["sale_id"] == "S4"][0]
    add_result(
        "T2",
        "Bloqueo/CAS cobros concurrentes misma venta",
        "paid=200 debt=50",
        {"a": box["a"], "b": box["b"], "attempts_a": box["aa"], "attempts_b": box["ba"], "sale": s4},
        abs(s4["paid"] - 200) < 1e-9 and abs(s4["debt"] - 50) < 1e-9,
        "postgres-isolated",
    )

    # T3 partial concurrent valid
    post_apply(
        op(
            "mk-s5",
            snapshot()["version"],
            {"kind": "create_sale", "sale_id": "S5", "client": "C5", "total": 300},
        )
    )
    box = {"a": None, "b": None, "aa": [], "ba": []}

    def q1():
        box["a"], box["aa"] = apply_with_version_retry(
            "p-s5-1",
            {
                "kind": "add_payment",
                "sale_id": "S5",
                "payment_id": "P51",
                "amount": 80,
                "method": "Efectivo",
            },
        )

    def q2():
        box["b"], box["ba"] = apply_with_version_retry(
            "p-s5-2",
            {
                "kind": "add_payment",
                "sale_id": "S5",
                "payment_id": "P52",
                "amount": 70,
                "method": "Transferencia",
            },
        )

    a = threading.Thread(target=q1)
    b = threading.Thread(target=q2)
    a.start()
    b.start()
    a.join()
    b.join()
    s5 = [s for s in snapshot()["sales"] if s["sale_id"] == "S5"][0]
    add_result(
        "T3",
        "Cobros parciales concurrentes",
        "paid=150 debt=150",
        {"a": box["a"], "b": box["b"], "attempts_a": box["aa"], "attempts_b": box["ba"], "sale": s5},
        abs(s5["paid"] - 150) < 1e-9 and abs(s5["debt"] - 150) < 1e-9,
        "postgres-isolated",
    )

    # T4 overpay prevention
    post_apply(
        op(
            "mk-s6",
            snapshot()["version"],
            {"kind": "create_sale", "sale_id": "S6", "client": "C6", "total": 100},
        )
    )
    box = {"a": None, "b": None, "aa": [], "ba": []}

    def e1():
        box["a"], box["aa"] = apply_with_version_retry(
            "p-s6-1",
            {
                "kind": "add_payment",
                "sale_id": "S6",
                "payment_id": "P61",
                "amount": 80,
                "method": "Efectivo",
            },
        )

    def e2():
        box["b"], box["ba"] = apply_with_version_retry(
            "p-s6-2",
            {
                "kind": "add_payment",
                "sale_id": "S6",
                "payment_id": "P62",
                "amount": 40,
                "method": "Transferencia",
            },
        )

    a = threading.Thread(target=e1)
    b = threading.Thread(target=e2)
    a.start()
    b.start()
    a.join()
    b.join()
    s6 = [s for s in snapshot()["sales"] if s["sale_id"] == "S6"][0]
    all_attempts = box["aa"] + box["ba"]
    overpay_any = any(r.get("code") == "OVERPAY_CONFLICT" for r in all_attempts)
    finals = {box["a"].get("code"), box["b"].get("code")}
    add_result(
        "T4",
        "Prevención sobrecobros",
        "OVERPAY_CONFLICT; paid<=total",
        {"a": box["a"], "b": box["b"], "attempts_a": box["aa"], "attempts_b": box["ba"], "sale": s6},
        overpay_any and s6["paid"] <= 100.0 + 1e-9 and "APPLIED" in finals,
        "postgres-isolated",
    )

    # T5 version mismatch retry same op_id
    v_stale = max(0, snapshot()["version"] - 1)
    first = post_apply(
        op(
            "same-op-retry-v",
            v_stale,
            {"kind": "create_sale", "sale_id": "S7", "client": "C7", "total": 10},
        )
    )
    second = post_apply(
        op(
            "same-op-retry-v",
            snapshot()["version"],
            {"kind": "create_sale", "sale_id": "S7", "client": "C7", "total": 10},
        )
    )
    add_result(
        "T5",
        "Reintento tras VERSION_MISMATCH (mismo op_id)",
        "mismatch luego APPLIED",
        {"first": first, "second": second},
        first.get("code") == "VERSION_MISMATCH" and second.get("code") == "APPLIED",
        "postgres-isolated",
    )

    # T6 response lost
    v = snapshot()["version"]
    lost = post_apply(
        op(
            "lost-op-1",
            v,
            {"kind": "create_sale", "sale_id": "S8", "client": "C8", "total": 22},
            drop=True,
        )
    )
    replay = post_apply(
        op(
            "lost-op-1",
            snapshot()["version"],
            {"kind": "create_sale", "sale_id": "S8", "client": "C8", "total": 22},
        )
    )
    add_result(
        "T6",
        "Pérdida de respuesta tras apply",
        "retry => REPLAY_APPLIED",
        {"lost": lost, "replay": replay},
        lost.get("code") == "RESPONSE_LOST_SIMULATED" and replay.get("code") == "REPLAY_APPLIED",
        "postgres-isolated",
    )

    # T7 simultaneous same op_id
    v = snapshot()["version"]
    out = []

    def r1():
        out.append(
            post_apply(
                op(
                    "simul-retry-op",
                    v,
                    {"kind": "create_sale", "sale_id": "S9", "client": "C9", "total": 9},
                )
            )
        )

    def r2():
        out.append(
            post_apply(
                op(
                    "simul-retry-op",
                    v,
                    {"kind": "create_sale", "sale_id": "S9", "client": "C9", "total": 9},
                )
            )
        )

    a = threading.Thread(target=r1)
    b = threading.Thread(target=r2)
    a.start()
    b.start()
    a.join()
    b.join()
    codes = sorted([x.get("code") for x in out])
    add_result(
        "T7",
        "Unicidad op_id bajo carrera",
        "APPLIED + REPLAY_APPLIED",
        {"ops": out, "codes": codes},
        ("APPLIED" in codes and ("REPLAY_APPLIED" in codes or codes.count("APPLIED") == 1)),
        "postgres-isolated",
    )

    # T8 payload mismatch
    v = snapshot()["version"]
    a1 = post_apply(
        op(
            "diff-opid",
            v,
            {"kind": "create_sale", "sale_id": "S10", "client": "C10", "total": 10},
        )
    )
    a2 = post_apply(
        op(
            "diff-opid",
            snapshot()["version"],
            {"kind": "create_sale", "sale_id": "S10", "client": "C10", "total": 11},
        )
    )
    add_result(
        "T8",
        "Unicidad op_id + payload_hash",
        "OP_ID_PAYLOAD_MISMATCH",
        {"first": a1, "second": a2},
        a2.get("code") == "OP_ID_PAYLOAD_MISMATCH",
        "postgres-isolated",
    )

    # T9 stale device
    v_old = max(0, snapshot()["version"] - 2)
    stale = post_apply(
        op(
            "stale-dev-op",
            v_old,
            {"kind": "create_sale", "sale_id": "S11", "client": "C11", "total": 11},
        )
    )
    retry = post_apply(
        op(
            "stale-dev-op",
            snapshot()["version"],
            {"kind": "create_sale", "sale_id": "S11", "client": "C11", "total": 11},
        )
    )
    add_result(
        "T9",
        "Dispositivo desactualizado",
        "mismatch luego APPLIED",
        {"stale": stale, "retry": retry},
        stale.get("code") == "VERSION_MISMATCH" and retry.get("code") == "APPLIED",
        "postgres-isolated",
    )

    # T10 tombstone
    post_apply(
        op(
            "mk-s12",
            snapshot()["version"],
            {"kind": "create_sale", "sale_id": "S12", "client": "C12", "total": 50},
        )
    )
    dv = snapshot()["version"]
    d1 = post_apply(
        op(
            "del-s12",
            dv,
            {"kind": "delete_sale", "sale_id": "S12", "tombstone_id": "tomb-s12"},
        )
    )
    d2 = post_apply(
        op(
            "pay-s12-after-del",
            snapshot()["version"],
            {
                "kind": "add_payment",
                "sale_id": "S12",
                "payment_id": "P12x",
                "amount": 10,
                "method": "Efectivo",
            },
        )
    )
    s12 = [s for s in snapshot()["sales"] if s["sale_id"] == "S12"][0]
    add_result(
        "T10",
        "Tombstone / no resurrección",
        "SALE_DELETED",
        {"del": d1, "pay_after": d2, "sale": s12, "tomb": snapshot()["tombstones"]},
        d2.get("code") == "SALE_DELETED" and s12["deleted"] is True,
        "postgres-isolated",
    )

    # T11 unexpected close
    v = snapshot()["version"]
    close_like = post_apply(
        op(
            "close-mid-op",
            v,
            {"kind": "create_sale", "sale_id": "S13", "client": "C13", "total": 13},
            drop=True,
        )
    )
    retry = post_apply(
        op(
            "close-mid-op",
            snapshot()["version"],
            {"kind": "create_sale", "sale_id": "S13", "client": "C13", "total": 13},
        )
    )
    add_result(
        "T11",
        "Cierre inesperado durante persistencia",
        "REPLAY_APPLIED",
        {"first": close_like, "retry": retry},
        retry.get("code") == "REPLAY_APPLIED",
        "postgres-isolated",
    )

    # T12 queue persistence
    queue = [
        op(
            "q-op-1",
            snapshot()["version"],
            {"kind": "create_sale", "sale_id": "S14", "client": "C14", "total": 14},
        )
    ]
    qfile = "/tmp/hielitos_queue_sim_pg.json"
    Path(qfile).write_text(json.dumps(queue))
    recovered = json.loads(Path(qfile).read_text())
    r = post_apply(recovered[0])
    if r.get("code") in ("APPLIED", "REPLAY_APPLIED"):
        Path(qfile).write_text("[]")
    q_after = json.loads(Path(qfile).read_text())
    add_result(
        "T12",
        "Persistencia cola tras cierre (dequeue solo APPLIED/REPLAY)",
        "cola vacía tras ack válido",
        {"apply": r, "queue_after": q_after},
        r.get("code") in ("APPLIED", "REPLAY_APPLIED") and q_after == [],
        "simulated-client+postgres",
    )

    # T13 five devices
    post_apply(
        op(
            "mk-s15",
            snapshot()["version"],
            {"kind": "create_sale", "sale_id": "S15", "client": "C15", "total": 1000},
        )
    )
    out = [None] * 5
    attempts_all = [None] * 5

    def worker(i):
        devices = ["dev-a", "dev-b", "dev-c", "dev-d", "dev-e"]
        res, attempts = apply_with_version_retry(
            f"c5-p-{i}",
            {
                "kind": "add_payment",
                "sale_id": "S15",
                "payment_id": f"P15{i}",
                "amount": 100,
                "method": "Transferencia",
            },
            device=devices[i],
        )
        out[i] = res
        attempts_all[i] = attempts

    th = [threading.Thread(target=worker, args=(i,)) for i in range(5)]
    [t.start() for t in th]
    [t.join() for t in th]
    s15 = [s for s in snapshot()["sales"] if s["sale_id"] == "S15"][0]
    add_result(
        "T13",
        "5 dispositivos concurrentes",
        "paid=500 debt=500",
        {"ops": out, "attempts": attempts_all, "sale": s15},
        abs(s15["paid"] - 500) < 1e-9 and abs(s15["debt"] - 500) < 1e-9,
        "postgres-isolated",
    )

    # T14 offline reconnect
    r1 = post_apply(
        op(
            "off-1",
            snapshot()["version"],
            {"kind": "create_sale", "sale_id": "S16", "client": "C16", "total": 160},
        )
    )
    r2 = post_apply(
        op(
            "off-2",
            snapshot()["version"],
            {
                "kind": "add_payment",
                "sale_id": "S16",
                "payment_id": "P16",
                "amount": 60,
                "method": "Efectivo",
            },
        )
    )
    s16 = [s for s in snapshot()["sales"] if s["sale_id"] == "S16"][0]
    add_result(
        "T14",
        "Offline y reconexión",
        "aplica sin perder identidad",
        {"r1": r1, "r2": r2, "sale": s16},
        r1.get("code") in ("APPLIED", "REPLAY_APPLIED")
        and r2.get("code") in ("APPLIED", "REPLAY_APPLIED")
        and abs(s16["paid"] - 60) < 1e-9,
        "simulated-client+postgres",
    )

    # T15 unauthorized — no bearer
    unauth = post_apply(
        op(
            "unauth-op",
            snapshot()["version"],
            {"kind": "create_sale", "sale_id": "S17", "client": "C17", "total": 17},
        ),
        auth=False,
    )
    add_result(
        "T15",
        "Rechazo cliente no autorizado (sin Bearer)",
        "401/UNAUTHORIZED",
        unauth,
        (unauth.get("http") == 401 or unauth.get("code") == "UNAUTHORIZED"),
        "postgres-isolated",
    )

    # T16 legacy V8 client blocked
    legacy = post_apply(
        op(
            "legacy-v8",
            snapshot()["version"],
            {"kind": "create_sale", "sale_id": "S18", "client": "C18", "total": 18},
        ),
        client_version="8.0.9",
    )
    add_result(
        "T16",
        "Bloqueo efectivo clientes V8 antiguos post-corte",
        "CLIENT_VERSION_BLOCKED",
        legacy,
        legacy.get("code") == "CLIENT_VERSION_BLOCKED",
        "postgres-isolated",
    )

    # T17 direct table write bypass blocked
    ok_bypass, ev = try_direct_write_bypass()
    add_result(
        "T17",
        "Imposibilidad de evadir CAS vía INSERT directo (rol RO)",
        "insufficient_privilege / 0 rows BYPASS",
        ev,
        ok_bypass,
        "postgres-isolated",
    )

    # T18 atomicity: entity + op_log + version in one txn (verified by applied version match)
    before = snapshot()["version"]
    ar = post_apply(
        op(
            "atomic-1",
            before,
            {"kind": "create_sale", "sale_id": "S19", "client": "C19", "total": 19},
        )
    )
    after = snapshot()
    op_row = [o for o in after["ops"] if o["op_id"] == "atomic-1"][0]
    sale_ok = any(s["sale_id"] == "S19" for s in after["sales"])
    atomic_ok = (
        ar.get("code") == "APPLIED"
        and after["version"] == before + 1
        and op_row["status"] == "applied"
        and op_row["applied_version"] == after["version"]
        and sale_ok
    )
    add_result(
        "T18",
        "Atomicidad entidad + op_log + version",
        "versión +1, op applied, entidad presente",
        {"before": before, "apply": ar, "after_version": after["version"], "op_row": op_row},
        atomic_ok,
        "postgres-isolated",
    )


def main():
    global PG_DSN
    # Prefer testing.postgresql ephemeral cluster
    postgresql = testing.postgresql.Postgresql(
        postgres_binary="/usr/lib/postgresql/16/bin/postgres",
        initdb_binary="/usr/lib/postgresql/16/bin/initdb",
    )
    dsn = postgresql.dsn()
    PG_DSN = {
        "user": dsn["user"],
        "password": dsn.get("password"),
        "host": dsn["host"],
        "port": int(dsn["port"]),
        "database": dsn["database"],
    }
    print("PG DSN", {k: PG_DSN[k] for k in ("host", "port", "database", "user")})

    conn = connect()
    # Ensure pgcrypto before function that might use digest — we don't use digest in final RPC
    cur = conn.cursor()
    cur.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto;")
    conn.commit()
    init_schema(conn)
    conn.close()

    server = ThreadingHTTPServer((HOST, PORT), H)
    th = threading.Thread(target=server.serve_forever, daemon=True)
    th.start()
    time.sleep(0.3)

    run_tests()
    snap = snapshot()
    server.shutdown()
    server.server_close()
    postgresql.stop()

    auth_doc = {
        "note": "Documentación de permisos — NO modificar producción",
        "not_api_key_only": True,
        "required": [
            "Authorization: Bearer <JWT o token de sesión por dispositivo/usuario>",
            "X-Device-Id allowlist o claim device_id firmado en JWT",
            "X-Client-Version >= 8.1.0 tras corte (bloquea V8)",
        ],
        "postgres_policies_proposed": [
            "REVOKE INSERT/UPDATE/DELETE ON sales,payments,tombstones,op_log,state_version FROM PUBLIC y roles de cliente",
            "GRANT EXECUTE ON FUNCTION apply_entity_op(...) TO hielitos_app_rw únicamente",
            "RLS: SELECT propio dispositivo/tenant; ninguna política de UPDATE/INSERT en tablas de entidad para rol cliente",
            "op_id PRIMARY KEY + payload_hash obligatorio; dequeue cliente solo con APPLIED/REPLAY_APPLIED",
            "Service role / SECURITY DEFINER solo en RPC; sin dual-write V8",
        ],
        "supabase_prod": "NO TOCado — este harness usa PostgreSQL 16 efímero local",
    }

    out = {
        "backend": {
            "type": "isolated-local-http+postgresql16",
            "host": f"http://{HOST}:{PORT}",
            "postgres": "testing.postgresql ephemeral (destroyed after run)",
            "production_supabase": False,
        },
        "auth_and_permissions_doc": auth_doc,
        "summary": {
            "total": len(RESULTS),
            "passed": sum(1 for r in RESULTS if r["passed"]),
            "failed": sum(1 for r in RESULTS if not r["passed"]),
        },
        "results": RESULTS,
        "final_snapshot": snap,
    }
    outp = Path("/opt/cursor/artifacts/V8_1_FUNCIONAL/CAS_RPC_POSTGRES_ISOLATED_TESTS.json")
    outp.write_text(json.dumps(out, indent=2, ensure_ascii=False, default=str))
    Path("/opt/cursor/artifacts/DESCARGAR_CAS_RPC_POSTGRES_ISOLATED_TESTS.json").write_text(
        outp.read_text()
    )
    print(json.dumps(out["summary"], ensure_ascii=False))
    fails = [r for r in RESULTS if not r["passed"]]
    if fails:
        print("FAILED:", json.dumps(fails, indent=2, ensure_ascii=False, default=str)[:4000])


if __name__ == "__main__":
    main()
