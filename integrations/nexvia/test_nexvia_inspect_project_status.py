"""Read-only transport and failure boundaries for native status discovery."""
from contextlib import contextmanager
import json
from types import SimpleNamespace
import unittest

import nexvia_inspect_project_status as probe


def request(url=probe.TARGET,method='GET',resource_type='document',post_data=None):
    return SimpleNamespace(url=url,method=method,resource_type=resource_type,post_data=post_data)


class ProjectStatusProbeTests(unittest.TestCase):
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
                return {'controls':[],'links':[],'grids':[]}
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
            else:self.assertEqual(probe.inspect(playwright_factory=playwright,creator=creator),{'controls':[],'links':[],'grids':[],'blocked':[]})
            self.assertEqual(events,['owned','guard','cleanup'])

    def test_missing_native_signin_stops_before_creating_an_owned_context(self):
        browser=SimpleNamespace(contexts=[SimpleNamespace(pages=[SimpleNamespace(url=probe.BASE+'/staff/login')])])
        @contextmanager
        def playwright():yield SimpleNamespace(chromium=SimpleNamespace(connect_over_cdp=lambda *a,**k:browser))
        creator=SimpleNamespace(quote_browser_context=lambda *args:self.fail('must not create an inspection page while signed out'))
        with self.assertRaisesRegex(probe.InspectionError,'sign-in is required'):
            probe.inspect(playwright_factory=playwright,creator=creator)


if __name__=='__main__':
    unittest.main()
