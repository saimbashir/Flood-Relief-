"""Role portal browser verification. Start main.py before running."""
from pathlib import Path
import sys,secrets
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from app import connect,query
from playwright.sync_api import sync_playwright
R=Path(__file__).resolve().parents[1]
URL='http://127.0.0.1:5058'
with sync_playwright() as p:
    b=p.chromium.launch(headless=True);errors=[];requests=[];new_users=[]
    try:
        landing=b.new_page(viewport={'width':1440,'height':1080});landing.on('pageerror',lambda e:errors.append(str(e)))
        landing.goto(URL,wait_until='networkidle');landing.locator('#publicCamps .camp-card').first.wait_for()
        landing.screenshot(animations='disabled',path=str(R/'docs/Portal_public.png'),full_page=True);landing.screenshot(animations='disabled',path=str(R/'docs/Frontend_Preview.png'))
        assert not landing.evaluate('document.documentElement.scrollWidth>innerWidth')
        canvas=landing.locator('.network-globe').first
        one=canvas.evaluate('(c)=>c.toDataURL()');landing.wait_for_timeout(250);two=canvas.evaluate('(c)=>c.toDataURL()');assert one!=two
        landing.locator('.public-motion').click();assert landing.locator('body').evaluate("b=>b.classList.contains('motion-paused')")
        landing.set_viewport_size({'width':390,'height':844});landing.screenshot(animations='disabled',path=str(R/'docs/Portal_mobile_public.png'),full_page=True)
        assert not landing.evaluate('document.documentElement.scrollWidth>innerWidth')
        landing.close();print('PASS public landing, animated canvas, motion pause, mobile landing',flush=True)
        routes={'admin':['reviews','workflow','reports','profile'],'staff':['reviews','workflow','profile'],'family':['familyRequest','tracking','profile'],'donor':['donate','impact','profile'],'volunteer':['tasks','profile']}
        for username,pages in routes.items():
            page=b.new_page(viewport={'width':1440,'height':1080});page.on('pageerror',lambda e:errors.append(str(e)))
            page.goto(URL,wait_until='networkidle');page.locator('#publicLogin').click();page.locator('[name=username]').fill(username);page.locator('[name=password]').fill('Flood@360Demo');page.locator('#modalForm button[type=submit]').click()
            page.locator('#workspace:not(.hidden)').wait_for();page.locator('#metrics .metric-card').first.wait_for()
            page.wait_for_timeout(450);page.screenshot(animations='disabled',path=str(R/'docs'/f'Portal_{username}.png'),full_page=True)
            for route in pages:
                page.locator(f'#nav [data-page="{route}"]').click();page.locator(f'#page-{route}:not(.hidden)').wait_for()
                if route=='workflow':page.locator('#assignForm').wait_for()
                if route=='reviews':page.locator('#reviewContent .review-section').first.wait_for()
                if route=='profile':page.locator('#passwordForm').wait_for()
                if route=='tasks':page.locator('#volunteerTasks .task-card').first.wait_for()
                if route=='reports':
                    page.locator('#reportForm [name=from]').fill('2000-01-01');page.locator('#reportForm [name=to]').fill('2099-01-01');page.locator('#reportForm button').first.click();page.locator('#reportTable tbody tr').first.wait_for()
                    with page.expect_download() as download:page.locator('#export').click()
                    assert download.value.suggested_filename=='FloodRelief360_Report.csv'
                if route=='familyRequest':
                    page.locator('#requestLines .supply-row').first.wait_for();page.locator('#familyRequestForm [name=remarks]').fill('Browser verification request')
                    with page.expect_response('**/api/family/request') as response:page.locator('#familyRequestForm').get_by_role('button',name='Submit aid request').click()
                    result=response.value.json();assert response.value.status==201,result
                    rid=query('SELECT request_id FROM dbo.Aid_Requests WHERE request_no=?',(result['request_no'],))[0]['request_id'];requests.append(rid)
                    page.locator('#familyTracking').get_by_text(result['request_no'],exact=True).wait_for()
                    page.locator(f'[data-withdraw="{rid}"]').click();page.locator('#modalForm button[type=submit]').click();page.locator('#familyTracking .status-pill.Withdrawn').first.wait_for()
                page.wait_for_timeout(450);page.screenshot(animations='disabled',path=str(R/'docs'/f'Portal_{username}_{route}.png'),full_page=True)
            if username=='admin':
                page.locator('[data-table=Families]').click();page.locator('#tbody tr').first.wait_for()
                assert page.locator('#thead th').count()<=7
                page.screenshot(animations='disabled',path=str(R/'docs/Tables_Preview.png'),full_page=True)
                page.locator('#tbody [data-details]').first.click();page.locator('.record-detail-grid').wait_for();assert page.locator('.record-detail-grid dt').count()>10
                page.locator('#closeRecordDetails').click()
                for table_width in [320,768,1024,1440]:
                    page.set_viewport_size({'width':table_width,'height':1080});page.wait_for_timeout(100)
                    assert not page.evaluate('document.documentElement.scrollWidth>innerWidth'),'directory overflow '+str(table_width)
                page.locator('#search').fill('Maryam');page.locator('#searchBtn').click();page.wait_for_function("document.querySelector('#count').textContent==='1 records'")
                page.locator('#addRecord').click();page.locator('#modalForm [name=cnic]').wait_for();page.locator('#closeModal').click()
            page.set_viewport_size({'width':390,'height':844});page.locator('#menuToggle').click();page.locator('#nav [data-page=overview]').click();page.locator('#metrics .metric-card').first.wait_for();page.wait_for_timeout(450);page.screenshot(animations='disabled',path=str(R/'docs'/f'Portal_mobile_{username}.png'),full_page=True)
            assert not page.evaluate('document.documentElement.scrollWidth>innerWidth'),username+' mobile overflow'
            page.close();print('PASS '+username+' portal pages and mobile layout',flush=True)
        page=b.new_page(viewport={'width':1365,'height':1000});page.on('pageerror',lambda e:errors.append(str(e)));page.goto(URL,wait_until='networkidle')
        page.locator('.hero-actions [data-signup=Donor]').click();suffix=secrets.token_hex(5)
        values={'full_name':'Browser Test Donor','username':'browser_'+suffix,'email':'browser_'+suffix+'@example.test','phone':'03000000000','cnic':'96'+str(secrets.randbelow(10**11)).zfill(11),'password':'Browser@360'}
        for k,v in values.items():page.locator(f'#modalForm [name={k}]').fill(v)
        with page.expect_response('**/api/register') as response:page.locator('#modalForm button[type=submit]').click()
        r=response.value.json();assert response.value.status==201,r;new_users.append(r['user']['id']);page.locator('#roleLabel').get_by_text('Donor portal',exact=True).wait_for();page.close()
        reduced=b.new_context(reduced_motion='reduce');page=reduced.new_page();page.goto(URL,wait_until='networkidle');assert page.locator('body').evaluate("b=>b.classList.contains('motion-paused')");reduced.close()
        assert not errors,errors
        print('PASS public signup, reduced motion; no JavaScript errors across all roles',flush=True)
    finally:
        b.close();c=connect()
        try:
            for rid in requests:
                c.execute('DELETE FROM dbo.Request_Users WHERE request_id=?',rid);c.execute('DELETE FROM dbo.Request_Items WHERE request_id=?',rid);c.execute('DELETE FROM dbo.Aid_Requests WHERE request_id=?',rid)
            for uid in new_users:c.execute('DELETE FROM dbo.Users WHERE user_id=?',uid)
            c.commit()
        finally:c.close()
