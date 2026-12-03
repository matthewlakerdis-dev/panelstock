"""Inspect native project-status controls without changing a project or its view."""
import json
import hashlib
import os
from pathlib import Path
import re
import stat
import sys
from urllib.parse import parse_qsl, urlsplit

BASE = 'https://lennox.nexvia.com.au'
TARGET = BASE + '/staff/projects'
DOCUMENT_URLS = {TARGET, TARGET+'/'}
READ_METHODS = {'GET', 'HEAD', 'OPTIONS'}
SENSITIVE = re.compile(r'token|secret|password|passwd|auth|csrf|session|cookie|signature|credential', re.I)
ACTION = re.compile(r'(?:^|[/_.-])(?:upload|delete|remove|save|create|add|modify|close|reopen|approve|send|email|print|logout|security|reset|archive|activate|deactivate|lock|unlock|move|copy|duplicate|restore|confirm|resend|update|submit)(?:[/_.-]|$)', re.I)
PUBLIC_SEGMENTS = {'staff','projects','project','data','read','list','index','grid','filter','search','get','json','ajax','status','statuses','active','open','closed','archived','api','assets','js','css'}


class InspectionError(ValueError):
    pass


def module_hashes(root=Path('/config')):
    result={}
    for name in ('nexvia_projects.py','nexvia_requests.py'):
        try:
            fd=os.open(root/name,os.O_RDONLY|getattr(os,'O_NOFOLLOW',0))
            with os.fdopen(fd,'rb') as stream:
                info=os.fstat(stream.fileno())
                raw=stream.read(524289) if stat.S_ISREG(info.st_mode) and info.st_size<=524288 else b''
            result[name]=hashlib.sha256(raw).hexdigest() if raw and len(raw)<=524288 else None
        except OSError:
            result[name]=None
    return result


def field_name(value):
    return value if isinstance(value, str) and re.fullmatch(r'[A-Za-z_][A-Za-z0-9_\[\].-]{0,79}', value) and not SENSITIVE.search(value) else '[other]'


def route_shape(value):
    """Only public route vocabulary and parameter names; never values or IDs."""
    try:
        target = urlsplit(value)
        if target.netloc != 'lennox.nexvia.com.au' or target.scheme != 'https':
            return {'origin':'other'}
        parts = [part if part.lower() in PUBLIC_SEGMENTS else '[id]' if part.isdigit() else '[other]' for part in target.path.split('/') if part]
        return {'origin':'nexvia','path':'/'+'/'.join(parts[:12]),
                'parameters':sorted({field_name(k) for k,_ in parse_qsl(target.query,max_num_fields=40) if not SENSITIVE.search(k)})[:20]}
    except (ValueError, TypeError):
        return {'origin':'invalid'}


def allowed_request(request):
    """The only document navigation is the exact project index."""
    try:
        target = urlsplit(request.url)
        if request.method.upper() not in READ_METHODS or target.scheme != 'https' or target.fragment or ACTION.search(target.path):
            return False
        if any(re.search(r'(?:^|[\[_.-])(?:action|operation|command|method|callback|delete|remove|save|create|submit|close|reopen|approve|send|email|print|logout)(?:$|[\]_.-])',k,re.I) for k,_ in parse_qsl(target.query,max_num_fields=40)):
            return False
        if getattr(request,'resource_type','other') == 'document':
            return request.method.upper() == 'GET' and request.url in DOCUMENT_URLS
        static = getattr(request,'resource_type','other') in {'script','stylesheet','image','font'} and bool(re.search(r'\.(?:js|css|png|jpe?g|gif|svg|ico|webp|woff2?|ttf|otf)$',target.path,re.I))
        if static:
            return True
        return target.netloc == 'lennox.nexvia.com.au' and not SENSITIVE.search(target.path) and bool(re.fullmatch(r'/[A-Za-z0-9_./-]*', target.path)) and bool(re.search(r'(?:^|[/_.-])projects?(?:[/_.-]|$)',target.path,re.I))
    except (ValueError, TypeError, AttributeError):
        return False


def blocked_shape(request):
    names = []
    try:
        raw = request.post_data or ''
        if len(raw) <= 8192:
            try:
                value = json.loads(raw)
                names = list(value) if isinstance(value,dict) else []
            except (ValueError,TypeError):
                names = [k for k,_ in parse_qsl(raw,max_num_fields=40)]
    except Exception:
        pass
    return {'method':request.method if request.method in {'GET','HEAD','OPTIONS','POST','PUT','PATCH','DELETE'} else '[other]',
            'route':route_shape(request.url), 'bodyFields':sorted({field_name(k) for k in names if not SENSITIVE.search(k)})[:20]}


STATUS_JS = r"""() => {
 const sensitive=/token|secret|password|passwd|auth|csrf|session|cookie|signature|credential/i;
 const status=/status|state|closed|active|archiv|complete|(?:^|_)open(?:_|$)/i;
 const enumLabel=/^(?:(?:(?:show|include|hide|exclude|only) )?(?:all|open|closed|active|inactive|current|archived|completed|cancelled|canceled|live|pending)(?:[ -]projects?)?|in progress|on ?hold)$/i;
 const clean=v=>typeof v==='string'&&/^[A-Za-z_][A-Za-z0-9_\[\].-]{0,79}$/.test(v)&&!sensitive.test(v)?v:'[other]';
 const label=v=>{const s=String(v||'').replace(/\s+/g,' ').trim().replace(/\s*\(?\d+\)?\s*$/,'').trim();return enumLabel.test(s)?s:'[other]';};
 const scalar=v=>{if(v===null||typeof v==='boolean')return v;if(typeof v==='number')return Number.isFinite(v)&&Math.abs(v)<=9007199254740991?v:'[other]';if(typeof v==='string'&&v.length<=80&&(/^[-+]?\d{1,16}(?:\.\d{1,8})?$/.test(v)||/^(?:true|false)$/i.test(v)||enumLabel.test(v)))return v;return '[other]';};
 const optionValue=v=>scalar(v)!=='[other]'?scalar(v):typeof v==='string'&&/^(?:project[_-])?(?:status[_-])?(?:open|closed|active|inactive|archived|all|current|completed|cancelled|canceled|live|pending|\d{1,8})(?:[_-]projects?)?$/i.test(v)&&!sensitive.test(v)?v:'[other]';
 const terms=value=>{const out=[];const visit=(f,depth=0)=>{if(!f||depth>4||out.length>=12)return;if(Array.isArray(f)){for(const x of f.slice(0,12))visit(x,depth+1);}else if(Array.isArray(f.filters)){for(const x of f.filters.slice(0,12))visit(x,depth+1);}else if(status.test(f.field||'')&&!sensitive.test(f.field||''))out.push({field:clean(f.field),operator:['eq','neq','contains','startswith','endswith','isnull','isnotnull'].includes(f.operator)?f.operator:'[other]',value:scalar(f.value)});};visit(value);return out;};
 const path=(v,statusLink=false)=>{try{const u=new URL(v,document.baseURI||location.href);if(u.origin!==location.origin)return {origin:'other'};const publicParts=new Set(['staff','projects','project','data','read','list','index','grid','filter','search','get','json','ajax','status','statuses','active','open','closed','archived','api']);const filterTerms=[];for(const [k,v]of u.searchParams){if(sensitive.test(k)||v.length>8192)continue;try{filterTerms.push(...terms(JSON.parse(v)));}catch{}}return {origin:'nexvia',path:'/'+u.pathname.split('/').filter(Boolean).slice(0,12).map(x=>publicParts.has(x.toLowerCase())?x:/^\d+$/.test(x)?'[id]':'[other]').join('/'),parameters:[...new Set([...u.searchParams.keys()].filter(k=>!sensitive.test(k)).map(clean))].slice(0,20),statusParameters:[...u.searchParams].filter(([k])=>(status.test(k)||statusLink&&/^(?:view|filter|show|scope|type|display|mode|list|tab)$/i.test(k))&&!sensitive.test(k)).slice(0,8).map(([k,v])=>({field:clean(k),value:scalar(v)})),filterTerms:filterTerms.slice(0,12)};}catch{return {origin:'invalid'};}};
 const controls=[],links=[],grids=[],forms=[],tables=[],pagination=[];
 for(const el of document.querySelectorAll('select,input[type="radio"],input[type="checkbox"]')){
  if(controls.length>=15)break;const hint=[el.name,el.id,...[...el.labels||[]].map(x=>x.textContent)].join(' ');
  const opts=el.tagName==='SELECT'?[...el.options]:[];
  if(!status.test(hint)&&!(opts.some(o=>/^open(?: projects?)?$/i.test(label(o.textContent)))&&opts.some(o=>/^closed(?: projects?)?$/i.test(label(o.textContent)))))continue;
  controls.push({tag:el.tagName==='SELECT'?'select':el.type,field:clean(el.name||el.id),options:opts.slice(0,25).map(o=>({label:label(o.textContent),value:el.name==='form[status][]'&&/^\d{1,16}$/.test(o.value)?o.value:label(o.textContent)==='[other]'?'[other]':optionValue(o.value),selected:o.selected===true})),...(el.tagName==='SELECT'?{}:{value:scalar(el.value),checked:el.checked===true,label:label(el.labels?.[0]?.textContent)})});
 }
 const statusSelects=[...document.querySelectorAll('select')].filter(el=>el.name==='form[status][]').slice(0,3),seenForms=new Set();
 for(const select of statusSelects){const form=select.form;if(!form||seenForms.has(form))continue;seenForms.add(form);const elements=[...form.elements].filter(el=>el.name&&!el.disabled&&!sensitive.test(el.name)),successful=elements.filter(el=>!['submit','button','reset','file'].includes(el.type)&&(!['radio','checkbox'].includes(el.type)||el.checked)&&(!(el.tagName==='SELECT')||[...el.options].some(o=>o.selected&&!o.disabled)));forms.push({method:['get','post'].includes(form.method)?form.method.toUpperCase():'[other]',action:path(form.action),controlCount:elements.length,successfulControls:successful.slice(0,40).map(el=>({field:clean(el.name),type:el.tagName==='SELECT'?'select':el.type||'[other]'})),statusOptionIds:[...select.options].filter(o=>/^\d{1,16}$/.test(o.value)).slice(0,25).map(o=>o.value)});}
 for(const a of document.querySelectorAll('a[href]')){if(links.length>=20)break;const text=label(a.textContent);if(text==='[other]')continue;let u;try{u=new URL(a.getAttribute('href'),document.baseURI||location.href);}catch{continue;}if(u.origin!==location.origin||!/^\/staff\/projects(?:\/|$|-)/.test(u.pathname))continue;links.push({label:text,route:path(u.href,true),selected:a.getAttribute('aria-current')==='page'||a.closest('li')?.classList.contains('active')===true});}
 const jq=window.jQuery||window.$,seen=new Set();
 if(typeof jq==='function')for(const el of document.querySelectorAll('[data-role="grid"],.k-grid')){
  if(grids.length>=5)break;let grid;try{grid=jq(el).data('kendoGrid');}catch{continue;}if(!grid||seen.has(grid)||!grid.dataSource)continue;seen.add(grid);const ds=grid.dataSource,options=ds.options||{},model=options.schema?.model||{},columns=(grid.columns||grid.options?.columns||[]).filter(c=>status.test(c.field||'')||/^(?:status|state|closed|active)$/i.test(String(c.title||''))).slice(0,12).map(c=>({field:clean(c.field),title:/^(?:status|state|closed|active)$/i.test(String(c.title||''))?c.title:'[other]'}));
  let rows=[];try{rows=Array.from(ds.data()).slice(0,100);}catch{}
  const names=new Set([...Object.keys(model.fields||{}),...rows.flatMap(r=>r&&typeof r==='object'?Object.keys(r):[])].filter(k=>status.test(k)&&!sensitive.test(k)));for(const c of columns)if(c.field!=='[other]')names.add(c.field);
  const values=[...names].slice(0,12).map(k=>({field:clean(k),type:['string','number','boolean','date'].includes(model.fields?.[k]?.type)?model.fields[k].type:'[other]',values:[...new Set(rows.map(r=>scalar(r[k])))].slice(0,12)}));
  const count=name=>{try{if(typeof ds[name]!=='function')return null;const n=ds[name]();return typeof n==='number'&&Number.isSafeInteger(n)&&n>=0?n:null;}catch{return null;}};
  let filters=[];try{filters=terms(ds.filter());}catch{}
  const read=options.transport?.read||ds.transport?.options?.read;let transport={kind:typeof read};if(typeof read==='string')transport={kind:'url',method:'GET',route:path(read)};else if(read&&typeof read==='object')transport={kind:'object',method:['GET','HEAD','OPTIONS','POST','PUT','PATCH','DELETE'].includes(String(read.type||'GET').toUpperCase())?String(read.type||'GET').toUpperCase():'[other]',route:typeof read.url==='string'?path(read.url):{origin:'dynamic'},parameterNames:read.data&&typeof read.data==='object'?Object.keys(read.data).filter(k=>!sensitive.test(k)).slice(0,20).map(clean):[]};
  grids.push({projectLinkCount:[...el.querySelectorAll('a[href]')].filter(a=>/\/staff\/project\/\d+\/modify\/?(?:[?#]|$)/.test(a.getAttribute('href')||'')).length,total:count('total'),pageSize:count('pageSize'),pageIndex:count('page'),localRowCount:rows.length,serverPaging:options.serverPaging===true,serverFiltering:options.serverFiltering===true,columns,statusFields:values,filters,transport});
 }
 const projectId=a=>{try{const u=new URL(a.getAttribute('href'),document.baseURI||location.href),m=u.pathname.match(/^\/staff\/project\/(\d+)\/modify\/?$/);return u.origin===location.origin&&m?m[1]:null;}catch{return null;}},projectLink=a=>projectId(a)!==null;
 const headerRole=value=>{const text=String(value||'').replace(/\s+/g,' ').trim().toLowerCase();return /^(?:project )?status$|^state$/.test(text)?'status':/^(?:project(?: name)?|name)$/.test(text)?'project':/^(?:project )?(?:number|no\.?|code|reference)$/.test(text)?'number':/^(?:actions?|client|address|type|start date|end date)$/.test(text)?text:'[other]';};
 const integer=value=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:null;
 for(const table of document.querySelectorAll('table')){if(tables.length>=5)break;const projectLinks=[...table.querySelectorAll('a[href]')].filter(projectLink);if(!projectLinks.length)continue;const headers=[...(table.tHead?.rows?.[table.tHead.rows.length-1]?.cells||table.querySelector('tr')?.cells||[])].slice(0,30).map((cell,index)=>({index,role:headerRole(cell.textContent)})),statusColumns=headers.filter(h=>h.role==='status').map(h=>h.index),rows=[...table.tBodies].flatMap(body=>[...body.rows]),projectRows=rows.filter(row=>[...row.querySelectorAll('a[href]')].some(projectLink)),closedRows=projectRows.filter(row=>statusColumns.some(index=>/^closed(?: projects?)?$/i.test(label(row.cells[index]?.textContent)))).length;
  let dataTable=null;try{const initialized=typeof jq==='function'&&typeof jq.fn?.dataTable?.isDataTable==='function'&&jq.fn.dataTable.isDataTable(table);if(initialized){const api=jq(table).DataTable(),info=api.page.info(),settings=typeof api.settings==='function'?api.settings()[0]:null,fields=api.columns().dataSrc().toArray();dataTable={pageInfo:Object.fromEntries(['page','pages','start','end','length','recordsTotal','recordsDisplay'].map(k=>[k,integer(info[k])])),serverSide:typeof info.serverSide==='boolean'?info.serverSide:typeof settings?.oFeatures?.bServerSide==='boolean'?settings.oFeatures.bServerSide:null,searchEmpty:typeof api.search()==='string'?api.search()==='':null,appliedRowCount:integer(api.rows({search:'applied'}).count()),localRowCount:integer(api.rows().count()),columns:fields.slice(0,30).map((field,index)=>({index,field:typeof field==='number'?integer(field):typeof field==='string'?clean(field):'[other]'})),statusColumnIndexes:statusColumns};}}catch{dataTable={inspection:'unavailable'};}
  tables.push({index:tables.length,headers,domRowCount:rows.length,projectRowCount:projectRows.length,projectLinkCount:projectLinks.length,uniqueProjectCount:new Set(projectLinks.map(projectId)).size,statusColumnIndexes:statusColumns,closedRowCount:statusColumns.length?closedRows:null,dataTable});
 }
 for(const a of document.querySelectorAll('a[href]')){if(pagination.length>=30)break;const parent=a.closest('.pagination,.pager,.dataTables_paginate,[class*="paginate"]'),rel=(a.getAttribute('rel')||'').toLowerCase();if(!parent&&!['next','prev','previous','first','last'].includes(rel))continue;let u;try{u=new URL(a.getAttribute('href'),document.baseURI||location.href);}catch{continue;}if(u.origin!==location.origin||!/^\/staff\/projects\/?$/.test(u.pathname))continue;const text=(a.textContent||'').replace(/\s+/g,' ').trim(),numericPaging=[...u.searchParams].filter(([k,v])=>/^(?:page|p|offset|skip|take|limit|per_page|page_size|pagesize)$/i.test(k)&&/^\d{1,7}$/.test(v)).slice(0,12).map(([k,v])=>({field:clean(k),value:v}));pagination.push({role:/^\d{1,7}$/.test(text)?'number':/^(?:next|previous|prev|first|last)$/i.test(text)?text.toLowerCase():'[other]',route:path(u.href),numericPaging,disabled:a.getAttribute('aria-disabled')==='true'||a.closest('li')?.classList.contains('disabled')===true});}
 return {controls,links,grids,forms,tables,pagination};
}"""


def inspect(*, playwright_factory=None, creator=None):
    sys.dont_write_bytecode = True
    blocked = []
    try:
        if creator is None:
            sys.path.insert(0,'/config')
            import nexvia_create as creator
        if playwright_factory is None:
            from playwright.sync_api import sync_playwright
            playwright_factory = sync_playwright
        with playwright_factory() as pw:
            browser = pw.chromium.connect_over_cdp('http://127.0.0.1:9222',timeout=15000)
            signed = next((c for c in browser.contexts if any(p.url.startswith(BASE+'/staff/') and '/login' not in p.url for p in c.pages)),None)
            if signed is None:
                raise InspectionError('Nexvia sign-in is required; no inspection performed.')
            with creator.quote_browser_context(browser,signed) as owned:
                page=owned.new_page()
                def guard(route):
                    if allowed_request(route.request):
                        return route.continue_()
                    if len(blocked)<8:
                        blocked.append(blocked_shape(route.request))
                    return route.abort()
                page.route('**/*',guard)
                response=page.goto(TARGET,wait_until='domcontentloaded',timeout=30000)
                if not response or response.status!=200 or page.url not in DOCUMENT_URLS:
                    raise InspectionError('Nexvia project listing is unavailable or signed out; no inspection performed.')
                try:
                    page.locator('a[href*="/staff/project/"][href*="/modify"], [data-role="grid"], select').first.wait_for(state='attached',timeout=5000)
                except Exception:
                    pass
                try:
                    page.wait_for_function("() => {const jq=window.jQuery||window.$;return typeof jq==='function'&&typeof jq.fn?.dataTable?.isDataTable==='function'&&[...document.querySelectorAll('table')].some(t=>t.querySelector('a[href*=\"/staff/project/\"]')&&jq.fn.dataTable.isDataTable(t));}",timeout=2000)
                except Exception:
                    pass
                report=page.evaluate(STATUS_JS)
        if not isinstance(report,dict) or set(report)!={'controls','links','grids','forms','tables','pagination'} or len(json.dumps(report))>30000:
            raise InspectionError('Project status metadata exceeded its bound; no inspection performed.')
        report['blocked']=blocked
        return report
    except InspectionError:
        raise
    except Exception:
        raise InspectionError('Read-only project status inspection stopped safely; nothing was changed.') from None


def main():
    report=inspect()
    print('Status controls:',json.dumps(report['controls'],separators=(',',':')))
    print('Search form:',json.dumps(report['forms'],separators=(',',':')))
    print('Project list:',json.dumps({**{key:report[key] for key in ('tables','pagination','grids','links','blocked')},'modules':module_hashes()},separators=(',',':')))


if __name__=='__main__':
    try:
        main()
    except InspectionError as error:
        raise SystemExit(str(error)) from None
