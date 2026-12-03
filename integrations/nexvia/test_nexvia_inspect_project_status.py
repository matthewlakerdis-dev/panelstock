"""Read-only transport and failure boundaries for native status discovery."""
from contextlib import contextmanager
import json
import hashlib
from pathlib import Path
import shutil
import tempfile
from types import SimpleNamespace
import unittest

import nexvia_inspect_project_status as probe

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright=None
CHROMIUM=shutil.which('chromium')


def request(url=probe.TARGET,method='GET',resource_type='document',post_data=None):
    return SimpleNamespace(url=url,method=method,resource_type=resource_type,post_data=post_data)


class ProjectStatusProbeTests(unittest.TestCase):
    def test_only_the_two_public_program_files_are_hashed(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder)
            (root/'nexvia_projects.py').write_bytes(b'PUBLIC MODULE')
            (root/'credentials.json').write_bytes(b'PRIVATE PASSWORD')
            self.assertEqual(probe.module_hashes(root),{'nexvia_projects.py':hashlib.sha256(b'PUBLIC MODULE').hexdigest(),'nexvia_requests.py':None})
            (root/'nexvia_requests.py').symlink_to(root/'credentials.json')
            self.assertIsNone(probe.module_hashes(root)['nexvia_requests.py'])

    def test_only_canonical_listing_documents_and_read_assets_are_allowed(self):
        for url in probe.DOCUMENT_URLS:
            self.assertTrue(probe.allowed_request(request(url)))
        for url in (probe.TARGET+'?status=1',probe.BASE+'/staff/project/40/modify','https://other.invalid/staff/projects',probe.TARGET+'#private'):
            self.assertFalse(probe.allowed_request(request(url)))
        self.assertTrue(probe.allowed_request(request('https://cdn.example.invalid/jquery.min.js',resource_type='script')))
        self.assertTrue(probe.allowed_request(request(probe.TARGET+'/data?filter%5Bstatus%5D=1',resource_type='xhr')))
        self.assertFalse(probe.allowed_request(request('https://other.invalid/private',resource_type='fetch')))
        self.assertFalse(probe.allowed_request(request(probe.BASE+'/staff/account/123',resource_type='xhr')))

    def test_mutations_and_native_policy_or_registration_are_always_blocked(self):
        for method in ('POST','PUT','PATCH','DELETE'):
            self.assertFalse(probe.allowed_request(request(method=method)))
        for path in ('/staff/project-close/40','/staff/project/40/close','/staff/upload/details/99','/upload/security','/staff/project-purchase-order-print/40/1464','/staff/projects?action=close','/staff/projects?method=POST','/staff/projects?form%5Bdelete%5D=1'):
            self.assertFalse(probe.allowed_request(request(probe.BASE+path,resource_type='xhr')),path)

    def test_blocked_metadata_never_contains_query_body_values_or_sensitive_names(self):
        secret='PRIVATE_CUSTOMER_PASSWORD'
        item=probe.blocked_shape(request(probe.TARGET+'?status=1&token='+secret,method='POST',resource_type='xhr',post_data=json.dumps({'filter[status]':secret,'csrfToken':secret,'project_name':secret})))
        encoded=json.dumps(item)
        self.assertNotIn(secret,encoded)
        self.assertNotIn('csrfToken',encoded)
        self.assertNotIn('token',encoded)
        self.assertEqual(item['bodyFields'],['filter[status]','project_name'])
        self.assertEqual(probe.field_name('filter[project_status_id]'),'filter[project_status_id]')
        self.assertEqual(probe.field_name('sessionToken'),'[other]')

    def test_owned_context_closed_and_primary_browser_preserved_after_success_and_failure(self):
        for failure in (False,True):
            events=[]
            page=SimpleNamespace(url=probe.TARGET)
            page.route=lambda pattern,handler:events.append('guard')
            page.goto=lambda *args,**kwargs:SimpleNamespace(status=200)
            page.locator=lambda *args:SimpleNamespace(first=SimpleNamespace(wait_for=lambda **kw:None))
            def evaluate(source):
                self.assertEqual(source,probe.STATUS_JS)
                if failure:raise RuntimeError('PRIVATE_FAILURE')
                return {'controls':[],'links':[],'grids':[],'forms':[],'tables':[],'pagination':[]}
            page.evaluate=evaluate
            signed=SimpleNamespace(pages=[SimpleNamespace(url=probe.TARGET)])
            browser=SimpleNamespace(contexts=[signed],close=lambda:events.append('PRIMARY_CLOSED'))
            @contextmanager
            def owned(actual_browser,actual_signed):
                self.assertIs(actual_browser,browser);self.assertIs(actual_signed,signed)
                events.append('owned')
                try:yield SimpleNamespace(new_page=lambda:page)
                finally:events.append('cleanup')
            @contextmanager
            def playwright():yield SimpleNamespace(chromium=SimpleNamespace(connect_over_cdp=lambda *a,**k:browser))
            creator=SimpleNamespace(quote_browser_context=owned)
            if failure:
                with self.assertRaisesRegex(probe.InspectionError,'stopped safely') as caught:probe.inspect(playwright_factory=playwright,creator=creator)
                self.assertNotIn('PRIVATE_FAILURE',str(caught.exception))
            else:self.assertEqual(probe.inspect(playwright_factory=playwright,creator=creator),{'controls':[],'links':[],'grids':[],'forms':[],'tables':[],'pagination':[],'blocked':[]})
            self.assertEqual(events,['owned','guard','cleanup'])

    def test_missing_native_signin_stops_before_creating_an_owned_context(self):
        browser=SimpleNamespace(contexts=[SimpleNamespace(pages=[SimpleNamespace(url=probe.BASE+'/staff/login')])])
        @contextmanager
        def playwright():yield SimpleNamespace(chromium=SimpleNamespace(connect_over_cdp=lambda *a,**k:browser))
        creator=SimpleNamespace(quote_browser_context=lambda *args:self.fail('must not create an inspection page while signed out'))
        with self.assertRaisesRegex(probe.InspectionError,'sign-in is required'):
            probe.inspect(playwright_factory=playwright,creator=creator)

    @unittest.skipUnless(sync_playwright and CHROMIUM,'Local browser fixture requires Chromium and Playwright')
    def test_status_search_form_and_existing_datatable_are_observed_without_mutation(self):
        html='''<form action="/staff/projects" method="get"><select name="form[status][]" multiple>
<option value="1">Pending</option><option value="2">PRIVATE CUSTOMER</option><option value="7">Closed</option></select>
<input name="csrfToken" value="PRIVATE SECRET"><input name="form[search]" value="PRIVATE CUSTOMER"></form>
<table id="projects"><thead><tr><th>Project</th><th>Status</th></tr></thead><tbody>
<tr><td><a href="/staff/project/40/modify">PRIVATE CUSTOMER</a><a href="/staff/project/40/modify">Open Project</a></td><td>Closed</td></tr>
<tr><td><a href="/staff/project/41/modify">Closed</a></td><td>Pending</td></tr></tbody></table>
<nav class="pagination"><a href="?page=2&amp;token=PRIVATE_SECRET">Next</a></nav>'''
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=CHROMIUM,headless=True,args=['--no-sandbox'])
            try:
                page=browser.new_page()
                page.route('**/*',lambda route:route.fulfill(status=200,content_type='text/html',body=html))
                page.goto(probe.TARGET)
                page.evaluate('''() => {window.mutations=0;window.dtGetters=0;const api={page:{info:()=>({page:0,pages:5,start:0,end:2,length:2,recordsTotal:10,recordsDisplay:10,serverSide:true})},settings:()=>[{oFeatures:{bServerSide:true}}],search:()=>'',rows:()=>({count:()=>2}),columns:()=>({dataSrc:()=>({toArray:()=>['project_name','status_id']})}),draw:()=>{window.mutations++;throw Error('mutation');}};const jq=()=>({DataTable:()=>{window.dtGetters++;return api;},data:()=>undefined});jq.fn={dataTable:{isDataTable:t=>t.id==='projects'}};window.jQuery=jq;document.addEventListener('click',()=>window.mutations++);document.addEventListener('change',()=>window.mutations++);document.addEventListener('submit',()=>window.mutations++);}''')
                report=page.evaluate(probe.STATUS_JS)
                self.assertEqual(page.evaluate('window.mutations'),0)
                self.assertEqual(page.evaluate('window.dtGetters'),1)
            finally:
                browser.close()
        self.assertEqual(report['forms'][0]['method'],'GET')
        self.assertEqual(report['forms'][0]['statusOptionIds'],['1','2','7'])
        self.assertEqual(report['controls'][0]['options'][1],{'label':'[other]','value':'2','selected':False})
        self.assertNotIn('PRIVATE',json.dumps(report))
        self.assertNotIn('csrfToken',json.dumps(report))
        table=report['tables'][0]
        self.assertEqual((table['uniqueProjectCount'],table['projectLinkCount'],table['closedRowCount']),(2,3,1))
        self.assertEqual(table['statusColumnIndexes'],[1])
        self.assertEqual(table['dataTable']['pageInfo']['recordsTotal'],10)
        self.assertTrue(table['dataTable']['serverSide'])
        self.assertTrue(table['dataTable']['searchEmpty'])
        self.assertEqual(report['pagination'][0]['numericPaging'],[{'field':'page','value':'2'}])


if __name__=='__main__':
    unittest.main()
