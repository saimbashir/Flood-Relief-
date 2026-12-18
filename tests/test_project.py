"""Real SQL Server integration tests. Transactional probes always roll back."""
import sys,re,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from app import create_app,connect,SCHEMA,query
import pyodbc

class DatabaseTests(unittest.TestCase):
    def setUp(self):self.c=connect();self.cur=self.c.cursor()
    def tearDown(self):self.c.rollback();self.c.close()
    def scalar(self,s,*p):return self.cur.execute(s,p).fetchone()[0]
    def proc(self,s,*p):
        cur=self.cur.execute(s,p)
        while not cur.description and cur.nextset():pass
        return cur.fetchone()[0] if cur.description else None
    def candidate(self):
        row=self.cur.execute("SELECT TOP 1 ri.request_item_id,v.inventory_id FROM dbo.Request_Items ri JOIN dbo.Aid_Requests r ON r.request_id=ri.request_id JOIN dbo.Inventory v ON v.camp_id=r.camp_id JOIN dbo.Donation_Items di ON di.donation_item_id=v.donation_item_id AND di.item_id=ri.item_id WHERE r.status='Approved' AND ri.status='Approved' AND ri.quantity_approved-COALESCE((SELECT SUM(quantity_allocated) FROM dbo.Allocations WHERE request_item_id=ri.request_item_id AND status<>'Cancelled'),0)>=1 AND v.quantity_available>=1 ORDER BY ri.request_item_id").fetchone()
        self.assertIsNotNone(row,'An approved unallocated demo request is required.')
        return tuple(row)
    def test_all_18_entities_populated(self):
        self.assertEqual(len(SCHEMA),18)
        for name in SCHEMA:self.assertGreater(self.scalar(f'SELECT COUNT(*) FROM dbo.[{name}]'),0,name)
    def test_views_and_procedures_exist(self):
        for n in ['vw_Stock','vw_RequestProgress','vw_DistributionHistory','usp_AllocateAid','usp_ReceiveDonation','usp_RecordDelivery','usp_CancelAllocation','usp_ReliefReport']:
            self.assertIsNotNone(self.scalar('SELECT OBJECT_ID(?)','dbo.'+n))
    def test_allocate_and_cancel_restore_exact_balance(self):
        ri,iv=self.candidate();before=self.scalar('SELECT quantity_available FROM dbo.Inventory WHERE inventory_id=?',iv)
        aid=self.proc('EXEC dbo.usp_AllocateAid ?,?,?,?',ri,iv,1,1)
        self.assertEqual(self.scalar('SELECT quantity_available FROM dbo.Inventory WHERE inventory_id=?',iv),before-1)
        self.proc('EXEC dbo.usp_CancelAllocation ?,?',aid,'Integration test rollback')
        self.assertEqual(self.scalar('SELECT quantity_available FROM dbo.Inventory WHERE inventory_id=?',iv),before)
        self.assertEqual(self.scalar('SELECT COUNT(*) FROM dbo.Allocation_Users WHERE allocation_id=?',aid),2)
    def test_overallocation_rolls_back(self):
        ri,iv=self.candidate();before=self.scalar('SELECT quantity_available FROM dbo.Inventory WHERE inventory_id=?',iv)
        with self.assertRaises(pyodbc.Error):self.proc('EXEC dbo.usp_AllocateAid ?,?,?,?',ri,iv,99999,1)
        self.c.rollback();self.assertEqual(self.scalar('SELECT quantity_available FROM dbo.Inventory WHERE inventory_id=?',iv),before)
    def test_mismatched_item_rejected(self):
        ri,iv=self.candidate();other=self.scalar('SELECT TOP 1 v.inventory_id FROM dbo.Inventory v JOIN dbo.Donation_Items di ON di.donation_item_id=v.donation_item_id WHERE di.item_id<>(SELECT item_id FROM dbo.Request_Items WHERE request_item_id=?)',ri)
        with self.assertRaises(pyodbc.Error):self.proc('EXEC dbo.usp_AllocateAid ?,?,?,?',ri,other,1,1)
    def test_unverified_donation_cannot_be_stocked(self):
        di=self.scalar("SELECT TOP 1 di.donation_item_id FROM dbo.Donation_Items di JOIN dbo.Donations d ON d.donation_id=di.donation_id WHERE d.status='Offered'")
        with self.assertRaises(pyodbc.Error):self.proc('EXEC dbo.usp_ReceiveDonation ?,?,?,?',di,1,1,1)
    def test_partial_delivery_then_completion(self):
        ri,iv=self.candidate();aid=self.proc('EXEC dbo.usp_AllocateAid ?,?,?,?',ri,iv,1,1)
        did=self.proc('EXEC dbo.usp_RecordDelivery ?,?,?,?,?,?,?',aid,.4,'Test Receiver','9999999999999','Head','Signed receipt',1)
        self.assertEqual(self.scalar('SELECT status FROM dbo.Allocations WHERE allocation_id=?',aid),'Approved')
        self.proc('EXEC dbo.usp_RecordDelivery ?,?,?,?,?,?,?',aid,.6,'Test Receiver','9999999999999','Head','Signed receipt',1)
        self.assertEqual(self.scalar('SELECT status FROM dbo.Allocations WHERE allocation_id=?',aid),'Completed')
        self.assertEqual(self.scalar('SELECT COUNT(*) FROM dbo.Distribution_Users WHERE distribution_id=?',did),2)
    def test_excess_delivery_rejected(self):
        ri,iv=self.candidate();aid=self.proc('EXEC dbo.usp_AllocateAid ?,?,?,?',ri,iv,1,1)
        with self.assertRaises(pyodbc.Error):self.proc('EXEC dbo.usp_RecordDelivery ?,?,?,?,?,?,?',aid,2,'Test','9999999999999','Head','Receipt',1)
    def test_report_all_periods(self):
        for period in ['day','week','biweekly','month']:
            data=query('EXEC dbo.usp_ReliefReport ?,?,?',('2000-01-01','2099-01-01',period));self.assertGreater(len(data),0)
            self.assertTrue(all(r['quantity_delivered']>0 and r['unit'] for r in data))
    def test_report_rejects_reversed_dates(self):
        with self.assertRaises(pyodbc.Error):self.proc('EXEC dbo.usp_ReliefReport ?,?,?','2026-12-05','2026-01-01','day')
    def test_single_date_report_includes_full_day(self):
        day=self.scalar('SELECT TOP 1 CAST(delivered_on AS DATE) FROM dbo.Distributions ORDER BY delivered_on')
        expected=self.scalar('SELECT SUM(quantity_delivered) FROM dbo.Distributions WHERE CAST(delivered_on AS DATE)=?',day)
        data=query('EXEC dbo.usp_ReliefReport ?,?,?',(day,day,'day'))
        self.assertEqual(sum(r['quantity_delivered'] for r in data),float(expected))
    def test_partial_delivery_blocks_cancellation(self):
        ri,iv=self.candidate();aid=self.proc('EXEC dbo.usp_AllocateAid ?,?,?,?',ri,iv,1,1)
        self.proc('EXEC dbo.usp_RecordDelivery ?,?,?,?,?,?,?',aid,.4,'Test','9999999999999','Head','Receipt',1)
        with self.assertRaises(pyodbc.Error):self.proc('EXEC dbo.usp_CancelAllocation ?,?',aid,'Must reject after delivery')
    def test_stock_cannot_go_negative(self):
        ri,iv=self.candidate()
        self.cur.execute('UPDATE dbo.Inventory SET quantity_available=0 WHERE inventory_id=?',iv)
        with self.assertRaises(pyodbc.Error):self.proc('EXEC dbo.usp_AllocateAid ?,?,?,?',ri,iv,1,1)
    def test_role_unique_constraint(self):
        with self.assertRaises(pyodbc.Error):self.cur.execute("INSERT dbo.Family_Users(family_id,user_id,role) SELECT TOP 1 family_id,user_id,role FROM dbo.Family_Users")
    def test_multiline_allocation_trigger(self):
        ri,iv=self.candidate();before=self.scalar('SELECT quantity_available FROM dbo.Inventory WHERE inventory_id=?',iv)
        self.cur.execute("INSERT dbo.Allocations(allocation_no,request_item_id,inventory_id,quantity_allocated,allocated_at,approved_at,status) VALUES(CONCAT('T-',NEWID()),?,?,.5,SYSDATETIME(),SYSDATETIME(),'Approved'),(CONCAT('T-',NEWID()),?,?,.5,SYSDATETIME(),SYSDATETIME(),'Approved')",(ri,iv,ri,iv))
        self.assertEqual(self.scalar('SELECT quantity_available FROM dbo.Inventory WHERE inventory_id=?',iv),before-1)

class ApiTests(unittest.TestCase):
    def setUp(self):
        self.app=create_app({'TESTING':True});self.client=self.app.test_client();self.client.get('/')
        with self.client.session_transaction() as s:self.csrf=s['csrf']
        self.headers={'X-CSRF-Token':self.csrf}
    def login(self,name='admin'):
        r=self.client.post('/api/login',json={'username':name,'password':'Flood@360Demo'},headers=self.headers);self.assertEqual(r.status_code,200)
    def test_anonymous_denied(self):self.assertEqual(self.client.get('/api/records/Families').status_code,401)
    def test_csrf_rejected(self):self.assertEqual(self.client.post('/api/login',json={}).status_code,403)
    def test_invalid_login(self):self.assertEqual(self.client.post('/api/login',json={'username':'admin','password':'wrong'},headers=self.headers).status_code,401)
    def test_all_directories_and_search(self):
        self.login()
        for n in SCHEMA:
            r=self.client.get('/api/records/'+n);self.assertEqual(r.status_code,200,n);self.assertNotIn('password_hash',r.json['columns'])
        self.assertEqual(self.client.get('/api/records/Families?q=ZZZZ-NOT-PRESENT').json['total'],0)
        self.assertEqual(self.client.get('/api/records/Families?q=%27%20OR%201%3D1--').json['total'],0)
    def test_dashboard_and_reports(self):
        self.login();self.assertEqual(self.client.get('/api/dashboard').status_code,200)
        self.assertEqual(self.client.get('/api/reports?from=2000-01-01&to=2099-01-01&period=month').status_code,200)
        self.assertEqual(self.client.get('/api/reports?from=2026-12-05&to=2026-01-01').status_code,400)
    def test_donor_cannot_read_families_or_mutate_stock(self):
        self.login('donor');self.assertEqual(self.client.get('/api/records/Families').status_code,403)
        self.assertEqual(self.client.post('/api/workflow/allocate',json={},headers=self.headers).status_code,403)
        self.assertEqual(self.client.get('/api/dashboard').json['requests'],[])
        self.assertEqual(self.client.get('/api/my-donations').status_code,200)
    def test_volunteer_read_only(self):
        self.login('volunteer');self.assertEqual(self.client.get('/api/records/Families').status_code,403)
        self.assertEqual(self.client.post('/api/records/Families',json={},headers=self.headers).status_code,403)
        self.assertEqual(self.client.get('/api/volunteer/tasks').status_code,200)
    def test_staff_cannot_administer_accounts(self):
        self.login('staff');self.assertEqual(self.client.get('/api/records/Users').status_code,403)
        self.assertEqual(self.client.post('/api/records/NGOs',json={},headers=self.headers).status_code,403)
    def test_ledger_crud_blocked(self):
        self.login();self.assertEqual(self.client.post('/api/records/Inventory',json={},headers=self.headers).status_code,400)
    def test_donor_offer_does_not_increase_stock(self):
        self.login('donor');before=query('SELECT SUM(quantity_available) q FROM dbo.Inventory')[0]['q']
        r=self.client.post('/api/donate',json={'ngo_id':1,'item_id':1,'quantity':3},headers=self.headers);self.assertEqual(r.status_code,200,r.json)
        did=r.json['donation_id']
        try:
            self.assertEqual(query('SELECT status FROM dbo.Donations WHERE donation_id=?',(did,))[0]['status'],'Offered')
            self.assertEqual(query('SELECT SUM(quantity_available) q FROM dbo.Inventory')[0]['q'],before)
        finally:
            c=connect()
            try:
                c.execute('DELETE FROM dbo.Donation_Users WHERE donation_id=?',did);c.execute('DELETE FROM dbo.Donation_Items WHERE donation_id=?',did);c.execute('DELETE FROM dbo.Donations WHERE donation_id=?',did);c.commit()
            finally:c.close()
    def test_crud_area_and_cleanup(self):
        self.login();data={'area_name':'Integration test area','district':'Test','province':'Punjab','flood_severity':'Low','flood_start_date':'2026-12-01','accessibility_status':'Open','status':'Active'}
        r=self.client.post('/api/records/Affected_Areas',json=data,headers=self.headers);self.assertEqual(r.status_code,200,r.json)
        rid=r.json['result'][0]['id']
        try:
            data.update(area_id=rid,area_name='Updated integration test area');self.assertEqual(self.client.put('/api/records/Affected_Areas',json=data,headers=self.headers).status_code,200)
        finally:self.assertEqual(self.client.delete('/api/records/Affected_Areas',json={'area_id':rid},headers=self.headers).status_code,200)

if __name__=='__main__':unittest.main(verbosity=2)
