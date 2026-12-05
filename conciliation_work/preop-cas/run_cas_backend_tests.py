#!/usr/bin/env python3
import json, sqlite3, threading, time, hashlib, os
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib import request, error
from pathlib import Path

DB_PATH = '/tmp/hielitos_cas_isolated.db'
HOST, PORT = '127.0.0.1', 8787
API_KEY = 'pilot-secret-key'

# ---------- DB ----------
def db_conn():
    c = sqlite3.connect(DB_PATH, timeout=5.0, isolation_level=None, check_same_thread=False)
    c.execute('pragma journal_mode=WAL;')
    c.execute('pragma foreign_keys=ON;')
    return c

def init_db():
    if os.path.exists(DB_PATH):
        os.remove(DB_PATH)
    c = db_conn(); cur = c.cursor()
    cur.executescript('''
    create table state_version(id integer primary key check(id=1), version integer not null);
    insert into state_version(id,version) values(1,0);

    create table sales(
      sale_id text primary key,
      client text not null,
      total real not null,
      paid real not null default 0,
      debt real not null,
      status text not null,
      deleted integer not null default 0,
      created_at real not null,
      updated_at real not null
    );

    create table payments(
      payment_id text primary key,
      sale_id text not null references sales(sale_id),
      amount real not null,
      method text not null,
      created_at real not null,
      op_id text not null
    );

    create table tombstones(
      tombstone_id text primary key,
      entity_kind text not null,
      entity_id text not null,
      deleted_at real not null,
      op_id text not null
    );

    create table op_log(
      op_id text primary key,
      payload_hash text not null,
      status text not null,
      entity_kind text,
      entity_id text,
      last_error text,
      applied_version integer,
      response_json text,
      updated_at real not null
    );
    ''')
    c.close()

def payload_hash(payload):
    return hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(',', ':')).encode()).hexdigest()

# ---------- CAS apply ----------
def apply_operation(op):
    now = time.time()
    op_id = op['op_id']
    expected_version = int(op['expected_version'])
    payload = op['payload']
    p_hash = payload_hash(payload)

    con = db_conn(); cur = con.cursor()
    try:
        cur.execute('BEGIN IMMEDIATE')

        row = cur.execute('select payload_hash,status,applied_version,response_json from op_log where op_id=?', (op_id,)).fetchone()
        if row:
            old_hash, status, applied_v, resp_json = row
            if old_hash != p_hash:
                cur.execute('update op_log set status=?, last_error=?, updated_at=? where op_id=?',
                            ('rejected_payload_mismatch', 'same op_id different payload', now, op_id))
                con.commit()
                return {'ok': False, 'code': 'OP_ID_PAYLOAD_MISMATCH'}
            if status in ('applied','replay_applied'):
                cur.execute('update op_log set status=?, updated_at=? where op_id=?', ('replay_applied', now, op_id))
                con.commit()
                return {'ok': True, 'code': 'REPLAY_APPLIED', 'op_id': op_id, 'applied_version': applied_v}
            # received/rejected_* : allow legitimate retry with same op_id/hash
        else:
            cur.execute('insert into op_log(op_id,payload_hash,status,entity_kind,entity_id,updated_at) values(?,?,?,?,?,?)',
                        (op_id, p_hash, 'received', payload.get('kind'), payload.get('entity_id'), now))

        current_version = cur.execute('select version from state_version where id=1').fetchone()[0]
        if current_version != expected_version:
            cur.execute('update op_log set status=?, last_error=?, updated_at=? where op_id=?',
                        ('rejected_version_mismatch', f'expected {expected_version} current {current_version}', now, op_id))
            con.commit()
            return {'ok': False, 'code': 'VERSION_MISMATCH', 'current_version': current_version}

        kind = payload.get('kind')
        if kind == 'create_sale':
            sid = payload['sale_id']; total = float(payload['total'])
            cur.execute('insert into sales(sale_id,client,total,paid,debt,status,created_at,updated_at) values(?,?,?,?,?,?,?,?)',
                        (sid, payload.get('client',''), total, 0.0, total, 'Debe', now, now))

        elif kind == 'add_payment':
            sid = payload['sale_id']; amount = float(payload['amount'])
            method = payload.get('method','Efectivo')
            pid = payload['payment_id']
            srow = cur.execute('select total,paid,deleted from sales where sale_id=?', (sid,)).fetchone()
            if not srow:
                cur.execute('update op_log set status=?,last_error=?,updated_at=? where op_id=?', ('rejected_not_found','sale not found',now,op_id))
                con.commit(); return {'ok': False, 'code': 'SALE_NOT_FOUND'}
            total, paid, deleted = srow
            if deleted:
                cur.execute('update op_log set status=?,last_error=?,updated_at=? where op_id=?', ('rejected_deleted','sale deleted',now,op_id))
                con.commit(); return {'ok': False, 'code': 'SALE_DELETED'}
            if paid + amount > total + 1e-9:
                cur.execute('update op_log set status=?,last_error=?,updated_at=? where op_id=?', ('rejected_overpay',f'paid {paid} + amount {amount} > total {total}',now,op_id))
                con.commit(); return {'ok': False, 'code': 'OVERPAY_CONFLICT', 'paid': paid, 'amount': amount, 'total': total}
            cur.execute('insert into payments(payment_id,sale_id,amount,method,created_at,op_id) values(?,?,?,?,?,?)',
                        (pid, sid, amount, method, now, op_id))
            new_paid = paid + amount
            new_debt = round(total - new_paid, 2)
            status = 'Pagado' if new_debt <= 1e-9 else 'Debe'
            cur.execute('update sales set paid=?, debt=?, status=?, updated_at=? where sale_id=?',
                        (new_paid, max(0.0,new_debt), status, now, sid))

        elif kind == 'delete_sale':
            sid = payload['sale_id']; tid = payload['tombstone_id']
            srow = cur.execute('select deleted from sales where sale_id=?', (sid,)).fetchone()
            if not srow:
                cur.execute('update op_log set status=?,last_error=?,updated_at=? where op_id=?', ('rejected_not_found','sale not found',now,op_id))
                con.commit(); return {'ok': False, 'code': 'SALE_NOT_FOUND'}
            cur.execute('update sales set deleted=1,status=?,updated_at=? where sale_id=?', ('Eliminada', now, sid))
            cur.execute('insert or ignore into tombstones(tombstone_id,entity_kind,entity_id,deleted_at,op_id) values(?,?,?,?,?)',
                        (tid, 'sale', sid, now, op_id))

        else:
            cur.execute('update op_log set status=?,last_error=?,updated_at=? where op_id=?', ('rejected_unknown_kind',f'kind={kind}',now,op_id))
            con.commit(); return {'ok': False, 'code': 'UNKNOWN_KIND'}

        new_version = current_version + 1
        cur.execute('update state_version set version=? where id=1', (new_version,))
        resp = {'ok': True, 'code': 'APPLIED', 'op_id': op_id, 'new_version': new_version}
        cur.execute('update op_log set status=?,applied_version=?,response_json=?,updated_at=? where op_id=?',
                    ('applied', new_version, json.dumps(resp, ensure_ascii=False), now, op_id))
        con.commit()

        if op.get('simulate_drop_response'):
            return {'ok': False, 'code': 'RESPONSE_LOST_SIMULATED', 'applied': True, 'new_version': new_version}

        return resp

    except sqlite3.IntegrityError as e:
        con.rollback()
        return {'ok': False, 'code': 'INTEGRITY_ERROR', 'message': str(e)}
    except Exception as e:
        con.rollback()
        try:
            cur.execute('begin immediate')
            cur.execute('update op_log set status=?,last_error=?,updated_at=? where op_id=?', ('rejected_error', str(e), time.time(), op_id))
            con.commit()
        except Exception:
            pass
        return {'ok': False, 'code': 'ERROR', 'message': str(e)}
    finally:
        con.close()

# ---------- HTTP ----------
class H(BaseHTTPRequestHandler):
    def _json(self, code, obj):
        data = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('content-type','application/json; charset=utf-8')
        self.send_header('content-length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path.startswith('/snapshot'):
            con=db_conn(); cur=con.cursor()
            version=cur.execute('select version from state_version where id=1').fetchone()[0]
            sales=[dict(zip(['sale_id','client','total','paid','debt','status','deleted'],r)) for r in cur.execute('select sale_id,client,total,paid,debt,status,deleted from sales order by sale_id')]
            pays=[dict(zip(['payment_id','sale_id','amount','method','op_id'],r)) for r in cur.execute('select payment_id,sale_id,amount,method,op_id from payments order by payment_id')]
            ops=[dict(zip(['op_id','status','last_error','applied_version'],r)) for r in cur.execute('select op_id,status,last_error,applied_version from op_log order by rowid')]
            tomb=[dict(zip(['tombstone_id','entity_kind','entity_id'],r)) for r in cur.execute('select tombstone_id,entity_kind,entity_id from tombstones order by tombstone_id')]
            con.close()
            self._json(200, {'version':version,'sales':sales,'payments':pays,'ops':ops,'tombstones':tomb})
        else:
            self._json(404, {'ok':False,'code':'NOT_FOUND'})

    def do_POST(self):
        if self.path != '/apply':
            self._json(404, {'ok':False,'code':'NOT_FOUND'}); return
        if self.headers.get('X-API-Key') != API_KEY:
            self._json(401, {'ok':False,'code':'UNAUTHORIZED'}); return
        n=int(self.headers.get('content-length','0'))
        body=self.rfile.read(n)
        try:
            op=json.loads(body.decode())
        except Exception:
            self._json(400, {'ok':False,'code':'BAD_JSON'}); return
        resp=apply_operation(op)
        self._json(200, resp)

    def log_message(self, fmt, *args):
        return

# ---------- Client ----------
def post_apply(op, auth=True):
    data=json.dumps(op).encode()
    req=request.Request(f'http://{HOST}:{PORT}/apply', data=data, method='POST', headers={'content-type':'application/json'})
    if auth:
        req.add_header('X-API-Key', API_KEY)
    try:
        with request.urlopen(req, timeout=8) as r:
            return json.loads(r.read().decode())
    except error.HTTPError as e:
        try:
            return {'ok':False,'http':e.code, **json.loads(e.read().decode())}
        except Exception:
            return {'ok':False,'http':e.code}

def snapshot():
    with request.urlopen(f'http://{HOST}:{PORT}/snapshot', timeout=8) as r:
        return json.loads(r.read().decode())

# ---------- Tests ----------
RESULTS=[]

def add_result(id_, title, expected, obtained, passed, mode, evidence=None):
    RESULTS.append({'id':id_, 'title':title, 'expected':expected, 'obtained':obtained, 'passed':bool(passed), 'mode':mode, 'evidence':evidence or {}})


def op(op_id, expected_version, payload, drop=False):
    d={'op_id':op_id,'expected_version':expected_version,'payload':payload}
    if drop: d['simulate_drop_response']=True
    return d


def run_tests():
    # base sale
    r=post_apply(op('seed-sale-v1',0,{'kind':'create_sale','sale_id':'S1','client':'Cliente 1','total':300}))
    add_result('T0','Seed sale', 'APPLIED', r, r.get('code')=='APPLIED', 'real-backend')

    # 1 distinct concurrent ops
    out=[]
    def t1a(): out.append(post_apply(op('c1-sale2-v1',1,{'kind':'create_sale','sale_id':'S2','client':'C2','total':50})))
    def t1b(): out.append(post_apply(op('c2-sale3-v1',1,{'kind':'create_sale','sale_id':'S3','client':'C3','total':70})))
    a=threading.Thread(target=t1a); b=threading.Thread(target=t1b); a.start(); b.start(); a.join(); b.join()
    # retry mismatches
    sn=snapshot(); v=sn['version']
    for i,res in enumerate(list(out)):
        if res.get('code')=='VERSION_MISMATCH':
            sid='S2' if i==0 else 'S3'
            out.append(post_apply(op(f'c-retry-{sid}',v,{'kind':'create_sale','sale_id':sid,'client':sid,'total':50 if sid=='S2' else 70})))
            v=snapshot()['version']
    sn=snapshot(); sids={s['sale_id'] for s in sn['sales']}
    add_result('T1','2 dispositivos operaciones distintas','S2 y S3 aplicadas',{'ops':out,'sales':list(sids)}, {'S2','S3'}.issubset(sids), 'real-backend')

    # 2 same sale concurrent payments
    # ensure sale S4
    r=post_apply(op('mk-s4',snapshot()['version'],{'kind':'create_sale','sale_id':'S4','client':'C4','total':250}))
    v=snapshot()['version']
    out=[]
    def p1(): out.append(post_apply(op('p-s4-1',v,{'kind':'add_payment','sale_id':'S4','payment_id':'P41','amount':100,'method':'Efectivo'})))
    def p2(): out.append(post_apply(op('p-s4-2',v,{'kind':'add_payment','sale_id':'S4','payment_id':'P42','amount':100,'method':'Transferencia'})))
    a=threading.Thread(target=p1); b=threading.Thread(target=p2); a.start(); b.start(); a.join(); b.join()
    # retry mismatch ones
    cv=snapshot()['version']
    for res,oid,pid,m in [(out[0],'p-s4-1-r','P41r','Efectivo'),(out[1],'p-s4-2-r','P42r','Transferencia')]:
        if res.get('code')=='VERSION_MISMATCH':
            out.append(post_apply(op(oid,cv,{'kind':'add_payment','sale_id':'S4','payment_id':pid,'amount':100,'method':m})))
            cv=snapshot()['version']
    s4=[s for s in snapshot()['sales'] if s['sale_id']=='S4'][0]
    add_result('T2','2 dispositivos cobran misma venta','paid=200 debt=50',{'ops':out,'sale':s4}, abs(s4['paid']-200)<1e-9 and abs(s4['debt']-50)<1e-9, 'real-backend')

    # 3 partial concurrent valid
    post_apply(op('mk-s5',snapshot()['version'],{'kind':'create_sale','sale_id':'S5','client':'C5','total':300}))
    v=snapshot()['version']; out=[]
    def q1(): out.append(post_apply(op('p-s5-1',v,{'kind':'add_payment','sale_id':'S5','payment_id':'P51','amount':80,'method':'Efectivo'})))
    def q2(): out.append(post_apply(op('p-s5-2',v,{'kind':'add_payment','sale_id':'S5','payment_id':'P52','amount':70,'method':'Transferencia'})))
    a=threading.Thread(target=q1); b=threading.Thread(target=q2); a.start(); b.start(); a.join(); b.join()
    cv=snapshot()['version']
    for res,oid,pid,amt,m in [(out[0],'p-s5-1-r','P51r',80,'Efectivo'),(out[1],'p-s5-2-r','P52r',70,'Transferencia')]:
        if res.get('code')=='VERSION_MISMATCH':
            out.append(post_apply(op(oid,cv,{'kind':'add_payment','sale_id':'S5','payment_id':pid,'amount':amt,'method':m})))
            cv=snapshot()['version']
    s5=[s for s in snapshot()['sales'] if s['sale_id']=='S5'][0]
    add_result('T3','Cobros parciales concurrentes válidos','paid=150 debt=150',{'ops':out,'sale':s5}, abs(s5['paid']-150)<1e-9 and abs(s5['debt']-150)<1e-9, 'real-backend')

    # 4 partial concurrent exceed
    post_apply(op('mk-s6',snapshot()['version'],{'kind':'create_sale','sale_id':'S6','client':'C6','total':100}))
    v=snapshot()['version']; out=[]
    def e1(): out.append(post_apply(op('p-s6-1',v,{'kind':'add_payment','sale_id':'S6','payment_id':'P61','amount':80,'method':'Efectivo'})))
    def e2(): out.append(post_apply(op('p-s6-2',v,{'kind':'add_payment','sale_id':'S6','payment_id':'P62','amount':40,'method':'Transferencia'})))
    a=threading.Thread(target=e1); b=threading.Thread(target=e2); a.start(); b.start(); a.join(); b.join()
    # retry mismatches once
    cv=snapshot()['version']
    for res,oid,pid,amt,m in [(out[0],'p-s6-1-r','P61r',80,'Efectivo'),(out[1],'p-s6-2-r','P62r',40,'Transferencia')]:
        if res.get('code')=='VERSION_MISMATCH':
            out.append(post_apply(op(oid,cv,{'kind':'add_payment','sale_id':'S6','payment_id':pid,'amount':amt,'method':m})))
            cv=snapshot()['version']
    s6=[s for s in snapshot()['sales'] if s['sale_id']=='S6'][0]
    overpay_any = any(r.get('code')=='OVERPAY_CONFLICT' for r in out)
    add_result('T4','Concurrente excede saldo','al menos un OVERPAY_CONFLICT; sin recorte silencioso',{'ops':out,'sale':s6}, overpay_any and s6['paid']<=100.0+1e-9, 'real-backend')

    # 5 version conflict then retry same op_id
    v_stale=max(0, snapshot()['version']-1)
    first=post_apply(op('same-op-retry-v',v_stale,{'kind':'create_sale','sale_id':'S7','client':'C7','total':10}))
    second=post_apply(op('same-op-retry-v',snapshot()['version'],{'kind':'create_sale','sale_id':'S7','client':'C7','total':10}))
    add_result('T5','VERSION_MISMATCH + reintento mismo op_id','primero mismatch, luego APPLIED',{'first':first,'second':second}, first.get('code')=='VERSION_MISMATCH' and second.get('code')=='APPLIED', 'real-backend')

    # 6 response lost after apply
    v=snapshot()['version']
    lost=post_apply(op('lost-op-1',v,{'kind':'create_sale','sale_id':'S8','client':'C8','total':22},drop=True))
    replay=post_apply(op('lost-op-1',snapshot()['version'],{'kind':'create_sale','sale_id':'S8','client':'C8','total':22}))
    add_result('T6','Respuesta perdida tras apply','retry => REPLAY_APPLIED',{'lost':lost,'replay':replay}, lost.get('code')=='RESPONSE_LOST_SIMULATED' and replay.get('code')=='REPLAY_APPLIED', 'real-backend')

    # 7 simultaneous retry same op_id
    v=snapshot()['version']
    out=[]
    def r1(): out.append(post_apply(op('simul-retry-op',v,{'kind':'create_sale','sale_id':'S9','client':'C9','total':9})))
    def r2(): out.append(post_apply(op('simul-retry-op',v,{'kind':'create_sale','sale_id':'S9','client':'C9','total':9})))
    a=threading.Thread(target=r1); b=threading.Thread(target=r2); a.start(); b.start(); a.join(); b.join()
    codes=sorted([x.get('code') for x in out])
    add_result('T7','Reintento simultáneo mismo op_id','APPLIED + REPLAY_APPLIED (o 2x replay si carrera tardía)',{'ops':out,'codes':codes}, ('APPLIED' in codes and ('REPLAY_APPLIED' in codes or codes.count('APPLIED')==1)), 'real-backend')

    # 8 same op_id different payload
    v=snapshot()['version']
    a1=post_apply(op('diff-opid',v,{'kind':'create_sale','sale_id':'S10','client':'C10','total':10}))
    a2=post_apply(op('diff-opid',snapshot()['version'],{'kind':'create_sale','sale_id':'S10','client':'C10','total':11}))
    add_result('T8','Mismo op_id payload diferente','OP_ID_PAYLOAD_MISMATCH',{'first':a1,'second':a2}, a2.get('code')=='OP_ID_PAYLOAD_MISMATCH', 'real-backend')

    # 9 stale device reconnect
    v_old=max(0,snapshot()['version']-2)
    stale=post_apply(op('stale-dev-op',v_old,{'kind':'create_sale','sale_id':'S11','client':'C11','total':11}))
    retry=post_apply(op('stale-dev-op',snapshot()['version'],{'kind':'create_sale','sale_id':'S11','client':'C11','total':11}))
    add_result('T9','Dispositivo desactualizado reconecta','mismatch luego applied mismo op_id',{'stale':stale,'retry':retry}, stale.get('code')=='VERSION_MISMATCH' and retry.get('code')=='APPLIED', 'real-backend')

    # 10 delete + no resurrection
    post_apply(op('mk-s12',snapshot()['version'],{'kind':'create_sale','sale_id':'S12','client':'C12','total':50}))
    dv=snapshot()['version']
    d1=post_apply(op('del-s12',dv,{'kind':'delete_sale','sale_id':'S12','tombstone_id':'tomb-s12'}))
    d2=post_apply(op('pay-s12-after-del',snapshot()['version'],{'kind':'add_payment','sale_id':'S12','payment_id':'P12x','amount':10,'method':'Efectivo'}))
    s12=[s for s in snapshot()['sales'] if s['sale_id']=='S12'][0]
    add_result('T10','Eliminación no resucita por sync','SALE_DELETED y tombstone presente',{'del':d1,'pay_after':d2,'sale':s12,'tomb':snapshot()['tombstones']}, d2.get('code')=='SALE_DELETED' and s12['deleted']==1, 'real-backend')

    # 11 close during persistence (server applies but no ack)
    v=snapshot()['version']
    close_like=post_apply(op('close-mid-op',v,{'kind':'create_sale','sale_id':'S13','client':'C13','total':13},drop=True))
    retry=post_apply(op('close-mid-op',snapshot()['version'],{'kind':'create_sale','sale_id':'S13','client':'C13','total':13}))
    add_result('T11','Cierre inesperado durante persistencia','retry => REPLAY_APPLIED',{'first':close_like,'retry':retry}, retry.get('code')=='REPLAY_APPLIED', 'real-backend')

    # 12 IndexedDB queue recovery (simulated client queue)
    queue=[op('q-op-1',snapshot()['version'],{'kind':'create_sale','sale_id':'S14','client':'C14','total':14})]
    # persist queue (simulate idb)
    qfile='/tmp/hielitos_queue_sim.json';
    Path(qfile).write_text(json.dumps(queue))
    # app restart recovers queue then sends
    recovered=json.loads(Path(qfile).read_text())
    r=post_apply(recovered[0]);
    if r.get('code') in ('APPLIED','REPLAY_APPLIED'):
        Path(qfile).write_text('[]')
    q_after=json.loads(Path(qfile).read_text())
    add_result('T12','Recuperación cola persistente','cola vacía solo tras APPLIED/REPLAY_APPLIED',{'apply':r,'queue_after':q_after}, r.get('code') in ('APPLIED','REPLAY_APPLIED') and q_after==[], 'simulated-client+real-backend')

    # 13 five clients concurrent
    post_apply(op('mk-s15',snapshot()['version'],{'kind':'create_sale','sale_id':'S15','client':'C15','total':1000}))
    base_v=snapshot()['version']
    out=[]
    def worker(i):
        res=post_apply(op(f'c5-p-{i}',base_v,{'kind':'add_payment','sale_id':'S15','payment_id':f'P15{i}','amount':100,'method':'Transferencia'}))
        if res.get('code')=='VERSION_MISMATCH':
            res=post_apply(op(f'c5-p-{i}-r',snapshot()['version'],{'kind':'add_payment','sale_id':'S15','payment_id':f'P15{i}r','amount':100,'method':'Transferencia'}))
        out.append(res)
    th=[threading.Thread(target=worker,args=(i,)) for i in range(5)]
    [t.start() for t in th]; [t.join() for t in th]
    s15=[s for s in snapshot()['sales'] if s['sale_id']=='S15'][0]
    add_result('T13','Cinco clientes concurrentes','paid=500 debt=500',{'ops':out,'sale':s15}, abs(s15['paid']-500)<1e-9 and abs(s15['debt']-500)<1e-9, 'real-backend')

    # 14 offline then reconnect
    offline_queue=[
      op('off-1',snapshot()['version'],{'kind':'create_sale','sale_id':'S16','client':'C16','total':160}),
      # second will likely need refreshed expected version
    ]
    r1=post_apply(offline_queue[0])
    r2=post_apply(op('off-2',snapshot()['version'],{'kind':'add_payment','sale_id':'S16','payment_id':'P16','amount':60,'method':'Efectivo'}))
    s16=[s for s in snapshot()['sales'] if s['sale_id']=='S16'][0]
    add_result('T14','Offline y reconexión','cola offline aplica sin perder identidad',{'r1':r1,'r2':r2,'sale':s16}, r1.get('code') in ('APPLIED','REPLAY_APPLIED') and r2.get('code') in ('APPLIED','REPLAY_APPLIED') and abs(s16['paid']-60)<1e-9, 'simulated-client+real-backend')

    # 15 unauthorized reject
    unauth = post_apply(op('unauth-op',snapshot()['version'],{'kind':'create_sale','sale_id':'S17','client':'C17','total':17}), auth=False)
    add_result('T15','Rechazo escrituras no autorizadas','401/UNAUTHORIZED',unauth, (unauth.get('http')==401 or unauth.get('code')=='UNAUTHORIZED'), 'real-backend')


def main():
    init_db()
    server=ThreadingHTTPServer((HOST,PORT), H)
    th=threading.Thread(target=server.serve_forever, daemon=True); th.start()
    time.sleep(0.2)

    run_tests()
    snap=snapshot()
    server.shutdown(); server.server_close()

    out={
      'backend': {'type':'isolated-local-http+sqlite','host':f'http://{HOST}:{PORT}','db':DB_PATH},
      'summary': {
        'total': len(RESULTS),
        'passed': sum(1 for r in RESULTS if r['passed']),
        'failed': sum(1 for r in RESULTS if not r['passed'])
      },
      'results': RESULTS,
      'final_snapshot': snap
    }
    outp=Path('/opt/cursor/artifacts/V8_1_FUNCIONAL/CAS_RPC_BACKEND_TESTS.json')
    outp.write_text(json.dumps(out, indent=2, ensure_ascii=False))
    print(json.dumps(out['summary'], ensure_ascii=False))

if __name__=='__main__':
    from pathlib import Path
    main()
