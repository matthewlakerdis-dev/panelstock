#!/usr/bin/env python3
"""Cache native projects while excluding Closed from new project choices.

The native /staff/projects search supplies every individual status except its
observed Closed ID 7. Historical names remain available for existing POs; only
a finite, successfully filtered capture replaces the separate choices list.
"""

import argparse
from collections import Counter
from datetime import datetime, timezone
import fcntl
from html.parser import HTMLParser
import json
import math
import os
from pathlib import Path
import re
import stat
import tempfile
import time
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit


ORIGIN = "https://lennox.nexvia.com.au"
INDEX_PATH = "/staff/projects"
PROJECTS = Path("/config/nexvia-projects.json")
MAX_PROJECTS = 5000
MAX_PAGES = 100
MAX_BYTES = 8 * 1024 * 1024
REFRESH_SECONDS = 24 * 60 * 60
RETRY_SECONDS = 15 * 60
PAGE_KEYS = {"page", "p", "offset", "skip", "take", "limit", "per_page", "page_size", "pagesize"}
CONTEXT_KEYS = {"sort", "order", "direction", "status", "view"}
STATUS_FIELD = "form[status][]"
CLOSED_STATUS = "7"
# Native scope modifiers share the status select but are not project statuses.
STATUS_SCOPE_MODIFIERS = {"my projects": "my projects only", "exported": "exported only"}
SCOPE_KEYS = {"version", "source", "statusField", "excludedStatus", "includedStatuses", "complete", "verifiedAt"}
ACTION_PATH = re.compile(r"(?:^|[/_.-])(?:upload|delete|remove|save|create|add|modify|close|reopen|approve|send|email|print|logout|security|reset|archive|activate|deactivate|lock|unlock|move|copy|duplicate|restore|confirm|resend|update|submit)(?:[/_.-]|$)", re.I)
VOID_TAGS = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}


class ProjectRefreshError(Exception):
    """Messages contain no remote bodies, credentials or customer names."""


def require(condition, message):
    if not condition:
        raise ProjectRefreshError(message)


def listing_url(value, base=ORIGIN + INDEX_PATH):
    """Accept only an actual same-origin native listing/pagination URL."""
    if not isinstance(value, str) or len(value) > 2000:
        return None
    try:
        url = urlsplit(urljoin(base, value))
        if url.scheme != "https" or url.netloc != "lennox.nexvia.com.au" or url.path.rstrip("/") != INDEX_PATH or url.fragment:
            return None
        query = parse_qsl(url.query, keep_blank_values=True)
        seen = set()
        for key, item in query:
            lowered = key.lower()
            if lowered == STATUS_FIELD:
                if not re.fullmatch(r"(?:0|[1-9][0-9]{0,15})", item) or item == CLOSED_STATUS or (lowered, item) in seen:
                    return None
                seen.add((lowered, item))
                continue
            if lowered in seen or lowered not in PAGE_KEYS | CONTEXT_KEYS | {"form[name]", "form[mode]"}:
                return None
            seen.add(lowered)
            if lowered in PAGE_KEYS:
                if not re.fullmatch(r"[0-9]{1,7}", item):
                    return None
            elif lowered == "form[name]":
                if item != "":
                    return None
            elif not re.fullmatch(r"[A-Za-z0-9_.-]{0,80}", item):
                return None
        return ORIGIN + INDEX_PATH + ("?" + urlencode(sorted(query)) if query else "")
    except ValueError:
        return None


def normalized_project(value):
    require(isinstance(value, dict), "Invalid saved project directory")
    identifier = value.get("projectPageId")
    name = value.get("name")
    require(type(identifier) is int and 0 < identifier <= 9007199254740991,
            "Invalid saved project identity")
    require(isinstance(name, str), "Invalid saved project label")
    cleaned = " ".join(name.split())
    require(0 < len(cleaned.encode("utf-16-le")) // 2 <= 160
            and not re.search(r"[\x00-\x1f\x7f]", cleaned), "Invalid saved project label")
    return {"projectPageId":identifier, "name":cleaned}


def project_rows(value):
    require(isinstance(value, list) and len(value) <= MAX_PROJECTS,
            "Invalid saved project directory")
    rows = {}
    for item in value:
        project = normalized_project(item)
        identifier = project["projectPageId"]
        require(identifier not in rows, "Duplicate saved project identity")
        rows[identifier] = project
    return rows


def included_statuses(value):
    require(isinstance(value, list) and 0 < len(value) <= 25
            and all(isinstance(item, str) and re.fullmatch(r"(?:0|[1-9][0-9]{0,15})", item) for item in value)
            and len(value) == len(set(value)) and CLOSED_STATUS not in value,
            "The native project status scope is invalid")
    return sorted(value, key=lambda item: (int(item), item))


def validate_open_scope(scope):
    require(isinstance(scope, dict) and set(scope) == SCOPE_KEYS
            and type(scope.get("version")) is int and scope["version"] == 1
            and scope.get("source") == INDEX_PATH and scope.get("statusField") == STATUS_FIELD
            and scope.get("excludedStatus") == CLOSED_STATUS and scope.get("complete") is True,
            "The saved open-project scope is invalid")
    statuses = included_statuses(scope.get("includedStatuses"))
    require(isinstance(scope.get("verifiedAt"), str), "The saved open-project time is invalid")
    try:
        stamp = datetime.fromisoformat(scope["verifiedAt"].replace("Z", "+00:00"))
        require(stamp.tzinfo is not None and stamp.utcoffset() is not None,
                "The saved open-project time is invalid")
    except ValueError as error:
        raise ProjectRefreshError("The saved open-project time is invalid") from error
    return {**scope, "includedStatuses": statuses}


def selection_count(value):
    historical = project_rows(value.get("projects"))
    if "openProjectScope" not in value:
        return len(historical)
    validate_open_scope(value["openProjectScope"])
    selected = project_rows(value.get("openProjects"))
    require(all(historical.get(identifier) == row for identifier, row in selected.items()),
            "The open-project directory does not match its historical names")
    return len(selected)


def build_open_snapshot(existing, capture, now):
    """Keep historical names separately from complete, filtered new choices."""
    require(isinstance(existing, dict) and isinstance(capture, dict)
            and type(now) in {int, float} and math.isfinite(now) and now >= 0,
            "The open-project snapshot is invalid")
    require(capture.get("complete") is True and capture.get("bounded") is False
            and type(capture.get("pageCount")) is int and 1 <= capture["pageCount"] <= MAX_PAGES
            and capture.get("source") == INDEX_PATH and capture.get("statusField") == STATUS_FIELD
            and capture.get("excludedStatus") == CLOSED_STATUS,
            "Project discovery did not verify the open-project listing")
    statuses = included_statuses(capture.get("includedStatuses"))
    observed = project_rows(capture.get("projects"))
    historical = {**project_rows(existing.get("projects", [])), **observed}
    require(len(historical) <= MAX_PROJECTS, "Project directory exceeds its size limit")
    try:
        stamp = datetime.fromtimestamp(now, timezone.utc).isoformat()
    except (ValueError, OSError, OverflowError) as error:
        raise ProjectRefreshError("The open-project snapshot time is invalid") from error
    sort = lambda values: sorted(values, key=lambda row: (row["name"].casefold(), row["projectPageId"]))
    scope = validate_open_scope({"version": 1, "source": INDEX_PATH, "statusField": STATUS_FIELD,
                                "excludedStatus": CLOSED_STATUS, "includedStatuses": statuses,
                                "complete": True, "verifiedAt": stamp})
    return {**existing, "projects": sort(historical.values()), "openProjects": sort(observed.values()),
            "openProjectScope": scope, "refreshedAt": stamp, "refreshSource": INDEX_PATH,
            "snapshotCompleteness": "complete"}


class ProjectPage(HTMLParser):
    """Extract the exact project links demonstrated by the existing exporter."""

    def __init__(self, source_url, exclude_navigation=False):
        super().__init__(convert_charrefs=True)
        self.source_url = source_url
        self.stack = []
        self.anchor = None
        self.projects = {}
        self.pagination = set()
        self.infinite_marker = False
        self.exclude_navigation = exclude_navigation
        self.more_control = None

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        classes = set((attributes.get("class") or "").lower().split())
        inactive = ("disabled" in attributes or "hidden" in attributes or attributes.get("aria-disabled") == "true"
                    or bool(classes & {"disabled", "hidden", "hide", "d-none"})
                    or bool(re.search(r"(?:display\s*:\s*none|visibility\s*:\s*hidden)", attributes.get("style", ""), re.I)))
        if any("infinite" in value for value in classes) or "data-infinite-scroll" in attributes or "infinite-scroll" in attributes:
            self.infinite_marker = True
        if not inactive and (any(re.search(r"(?:^|[-_])(?:load|show)[-_]?more(?:$|[-_])", value) for value in classes | {(attributes.get("id") or "").lower()})
                             or any(key in attributes for key in ("data-load-more", "data-show-more"))):
            self.infinite_marker = True
        if tag == "button":
            self.more_control = {"text": [], "inactive": inactive}
        parent_pager = any(pager for _, pager, _, _, _ in self.stack)
        pager = parent_pager or any("pagination" in value or value.endswith("pager") for value in classes)
        result_content = any(parent in {"main", "article"} for parent, _, _, _, _ in self.stack)
        chrome = any(ignored for _, _, ignored, _, _ in self.stack) or tag in {"nav", "aside"} or (tag in {"header", "footer"} and not result_content) or bool(
            classes & {"sidebar", "navbar", "topbar", "main-menu", "site-header", "site-footer", "main-navigation"}
            or (attributes.get("id") or "").lower() in {"sidebar", "navbar", "main-menu", "header", "footer"})
        disabled = attributes.get("aria-disabled") == "true" or "disabled" in classes or any(value for _, _, _, value, _ in self.stack)
        current = attributes.get("aria-current") == "page" or (pager and bool(classes & {"active", "current"})) or any(value for _, _, _, _, value in self.stack)
        if tag not in VOID_TAGS:
            self.stack.append((tag, pager, chrome, disabled, current))
        if tag == "a":
            rel = set((attributes.get("rel") or "").lower().split())
            aria = attributes.get("aria-label") or ""
            self.anchor = {"href":attributes.get("href", ""), "text":[],
                           "pager":pager or bool(rel & {"next", "prev", "previous", "first", "last"}) or bool(re.fullmatch(r"(?:page\s+[0-9]+|next(?: page)?|previous(?: page)?|first(?: page)?|last(?: page)?)", aria, re.I)),
                           "disabled":disabled,
                           "current":current,
                           "ignoredProject":self.exclude_navigation and chrome}

    def handle_data(self, value):
        if self.anchor is not None:
            self.anchor["text"].append(value)
        if self.more_control is not None:
            self.more_control["text"].append(value)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID_TAGS:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if tag == "button" and self.more_control is not None:
            if not self.more_control["inactive"] and re.fullmatch(r"(?:load|show)\s+more(?:\s+projects)?", " ".join("".join(self.more_control["text"]).split()), re.I):
                self.infinite_marker = True
            self.more_control = None
        if tag == "a" and self.anchor is not None:
            self._anchor(self.anchor)
            self.anchor = None
        for index in range(len(self.stack)-1, -1, -1):
            if self.stack[index][0] == tag:
                del self.stack[index:]
                break

    def _anchor(self, anchor):
        if not anchor["disabled"] and re.fullmatch(r"(?:load|show)\s+more(?:\s+projects)?", " ".join("".join(anchor["text"]).split()), re.I):
            self.infinite_marker = True
        try:
            url = urlsplit(urljoin(self.source_url, anchor["href"]))
        except ValueError:
            if self.exclude_navigation and anchor["pager"] and not anchor["disabled"]:
                self.infinite_marker = True
            return
        if url.scheme != "https" or url.netloc != "lennox.nexvia.com.au":
            if self.exclude_navigation and anchor["pager"] and not anchor["disabled"]:
                self.infinite_marker = True
            return
        match = re.fullmatch(r"/staff/project/([0-9]+)/modify/?", url.path)
        if match and not anchor["ignoredProject"]:
            name = " ".join("".join(anchor["text"]).split())
            if not name or name.casefold() == "open project":
                return
            project = normalized_project({"projectPageId":int(match[1]), "name":name})
            prior = self.projects.get(project["projectPageId"])
            if prior is None or len(name) > len(prior["name"]):
                self.projects[project["projectPageId"]] = project
        if anchor["pager"] and not anchor["disabled"]:
            text = " ".join("".join(anchor["text"]).split())
            if self.exclude_navigation and anchor["href"] in {"", "#"}:
                if not (anchor["current"] or text in {"...", "…"}):
                    self.infinite_marker = True
                return
            destination = listing_url(anchor["href"], self.source_url)
            if destination:
                self.pagination.add(destination)
            elif self.exclude_navigation:
                self.infinite_marker = True


def parse_project_page(html, source_url, *, scoped=False):
    require(isinstance(html, str) and len(html.encode()) <= MAX_BYTES,
            "Project listing exceeds its size limit")
    require(listing_url(source_url) is not None, "Unexpected project listing destination")
    parser = ProjectPage(source_url, exclude_navigation=scoped)
    parser.feed(html)
    return {"projects":list(parser.projects.values()),
            "pagination":sorted(parser.pagination), "infiniteMarker":parser.infinite_marker}


def collect_projects(read_page, budget_seconds=60, monotonic=time.monotonic):
    """Crawl native links only. A page failure invalidates the entire capture."""
    deadline = monotonic() + budget_seconds
    pending, visited, projects = [ORIGIN + INDEX_PATH], set(), {}
    bounded = False
    while pending:
        if len(visited) >= MAX_PAGES or monotonic() >= deadline:
            bounded = True
            break
        url = pending.pop(0)
        if url in visited:
            continue
        visited.add(url)
        snapshot = parse_project_page(read_page(url), url)
        for project in snapshot["projects"]:
            identifier = project["projectPageId"]
            previous = projects.get(identifier)
            if previous is None or len(project["name"]) > len(previous["name"]):
                projects[identifier] = project
        require(len(projects) <= MAX_PROJECTS, "Project directory exceeds its size limit")
        for target in snapshot["pagination"]:
            if target not in visited and target not in pending:
                pending.append(target)
    require(projects, "No authenticated project links were observed")
    return {"projects":list(projects.values()), "complete":False,
            "pageCount":len(visited), "bounded":bounded,
            "warning":"Project listing completeness is not verified; earlier cached projects were retained."}


def readonly_route(route):
    if route.request.method.upper() in {"GET", "HEAD", "OPTIONS"}:
        route.continue_()
    else:
        route.abort()


NATIVE_SEARCH_JS = r'''() => {
 const selects=[...document.querySelectorAll('select')].filter(el=>el.name==='form[status][]');
 if(selects.length!==1)return null;
 const select=selects[0],form=select.form;
 if(!form)return null;
 const controls=[...form.elements].filter(el=>el.name&&!el.disabled);
 const names=controls.filter(el=>el.name==='form[name]'),modes=controls.filter(el=>el.name==='form[mode]');
 return {method:form.method,action:form.action,target:form.target,enctype:form.enctype,
   multiple:select.multiple,options:[...select.options].map(o=>({value:o.value,label:o.textContent||'',disabled:o.disabled})),
   selected:[...select.selectedOptions].map(o=>o.value),
   nameCount:names.length,nameType:names[0]?.type,nameValue:names[0]?.value,
   modeCount:modes.length,modeType:modes[0]?.tagName,modeValue:modes[0]?.value,
   modeOptions:modes[0]?.tagName==='SELECT'?[...modes[0].options].filter(o=>!o.disabled).map(o=>o.value):[],
   fields:[...new FormData(form)].map(([k,v])=>[k,typeof v==='string'?v:null]),
   controls:controls.map(el=>({name:el.name,type:el.type,tag:el.tagName})),
   emptyResult:/\b(?:no\s+(?:(?:matching|open|active)\s+)?projects(?:\s+(?:found|available|to display))?|0\s+projects)\b/i.test(document.body.innerText)};
}'''

APPLY_SEARCH_JS = r'''values => {
 const selects=[...document.querySelectorAll('select')].filter(el=>el.name==='form[status][]');
 if(selects.length!==1||!selects[0].form)throw Error('project filter changed');
 const select=selects[0],form=select.form,names=[...form.elements].filter(el=>el.name==='form[name]');
 if(names.length!==1)throw Error('project filter changed');
 names[0].value='';for(const option of select.options)option.selected=values.includes(option.value);
 HTMLFormElement.prototype.submit.call(form);
}'''


def native_search_plan(state):
    """Bind the one permitted POST to the observed native search form."""
    require(isinstance(state, dict) and state.get("method") == "post"
            and state.get("action") in {ORIGIN + INDEX_PATH, ORIGIN + INDEX_PATH + "/"}
            and state.get("target") in {"", "_self"}
            and state.get("enctype") == "application/x-www-form-urlencoded"
            and state.get("multiple") is True,
            "The native project search form changed")
    require(state.get("nameCount") == 1 and state.get("nameType") in {"text", "search"}
            and isinstance(state.get("nameValue"), str) and state.get("modeCount") == 1
            and state.get("modeType") == "SELECT" and isinstance(state.get("modeValue"), str)
            and len(state["modeValue"]) <= 80 and state["modeValue"] in state.get("modeOptions", []),
            "The native project search fields changed")
    options = state.get("options")
    require(isinstance(options, list) and 1 <= len(options) <= 25
            and all(isinstance(item, dict) and isinstance(item.get("value"), str)
                    and isinstance(item.get("label"), str) and type(item.get("disabled")) is bool for item in options),
            "The native project status choices changed")
    closed = [item for item in options if " ".join(item["label"].split()).casefold() == "closed"]
    require(len(closed) == 1 and closed[0]["value"] == CLOSED_STATUS and not closed[0]["disabled"],
            "The native Closed project status changed")
    specific = []
    for item in options:
        label = " ".join(item["label"].split()).casefold()
        if item["value"] in STATUS_SCOPE_MODIFIERS:
            require(STATUS_SCOPE_MODIFIERS[item["value"]] == label,
                    "The native project status identity changed")
            continue
        if item["disabled"] or not item["value"] or re.match(
                r"^(?:please\s+)?(?:all|any|none|select|choose)\b", label, re.I):
            continue
        require(re.fullmatch(r"(?:0|[1-9][0-9]{0,15})", item["value"]),
                "The native project status identity changed")
        if item["value"] != CLOSED_STATUS:
            specific.append(item["value"])
    statuses = included_statuses(specific)
    fields, controls = state.get("fields"), state.get("controls")
    require(isinstance(fields, list) and len(fields) <= 64 and isinstance(controls, list),
            "The native project search fields changed")
    types = {}
    for control in controls:
        require(isinstance(control, dict) and isinstance(control.get("name"), str),
                "The native project search fields changed")
        types.setdefault(control["name"], []).append(control.get("type"))
    values, seen = [], set()
    for pair in fields:
        require(isinstance(pair, list) and len(pair) == 2 and all(isinstance(item, str) for item in pair),
                "The native project search fields changed")
        key, value = pair
        require(len(key) <= 160 and len(value) <= 4096 and not re.search(r"[\x00-\x1f\x7f]", key + value),
                "The native project search fields changed")
        if key == STATUS_FIELD:
            continue
        require(key not in seen, "The native project search fields changed")
        seen.add(key)
        if key == "form[name]":
            value = ""
        elif key == "form[mode]":
            require(value == state["modeValue"], "The native project mode changed")
        else:
            require(types.get(key) == ["hidden"] and re.search(r"csrf|token", key, re.I)
                    and not re.search(r"password|credential|session|cookie|delete|remove|create|save|close|reopen|approve|send|email|print|submit|action|operation|command", key, re.I),
                    "The native project search contains an unsupported field")
        values.append((key, value))
    require({"form[name]", "form[mode]"} <= seen, "The native project search fields changed")
    values += [(STATUS_FIELD, value) for value in statuses]
    return {"action": state["action"], "fields": values, "statuses": statuses, "mode": state["modeValue"]}


def verify_filtered_state(state, statuses, mode):
    plan = native_search_plan(state)
    require(plan["statuses"] == statuses and state.get("nameValue") == "" and plan["mode"] == mode
            and isinstance(state.get("selected"), list) and len(state["selected"]) == len(statuses)
            and set(state["selected"]) == set(statuses),
            "The native project Closed-status filter was not retained")
    return plan


def matches_search_request(request, plan):
    try:
        if request.method.upper() != "POST" or request.url != plan["action"]:
            return False
        raw = request.post_data
        if not isinstance(raw, str) or len(raw) > 32768:
            return False
        pairs = parse_qsl(raw, keep_blank_values=True, strict_parsing=True, max_num_fields=64, errors="strict")
        return Counter(pairs) == Counter(plan["fields"])
    except (ValueError, TypeError, UnicodeError, AttributeError):
        return False


def scoped_route(route, plan, counter):
    request = route.request
    try:
        target = urlsplit(request.url)
        if request.method.upper() == "POST":
            if counter["posts"] == 0 and matches_search_request(request, plan):
                counter["posts"] += 1
                return route.continue_()
            return route.abort()
        if request.method.upper() not in {"GET", "HEAD", "OPTIONS"} or target.scheme != "https" or ACTION_PATH.search(target.path):
            return route.abort()
        if any(re.search(r"(?:^|[\[_.-])(?:action|operation|command|method|delete|remove|save|create|submit|close|reopen|approve|send|email|print|logout)(?:$|[\]_.-])", key, re.I)
               for key, _ in parse_qsl(target.query, max_num_fields=64)):
            return route.abort()
        if getattr(request, "resource_type", "other") == "document" and listing_url(request.url) is None:
            return route.abort()
        return route.continue_()
    except (ValueError, TypeError, AttributeError):
        return route.abort()


def collect_open_projects(read_page, statuses, mode, budget_seconds=60, monotonic=time.monotonic):
    """Traverse the finite native listing; absence never labels an ID Closed."""
    statuses = included_statuses(statuses)
    deadline = monotonic() + budget_seconds
    pending, visited, rows = [ORIGIN + INDEX_PATH], set(), {}
    while pending:
        require(len(visited) < MAX_PAGES and monotonic() < deadline,
                "The filtered project listing exceeded its bound")
        url = pending.pop(0)
        if url in visited:
            continue
        visited.add(url)
        value = read_page(url)
        require(monotonic() < deadline, "The filtered project listing exceeded its bound")
        require(isinstance(value, dict), "The filtered project listing is unavailable")
        verify_filtered_state(value.get("state"), statuses, mode)
        snapshot = parse_project_page(value.get("html"), url, scoped=True)
        require(not snapshot["infiniteMarker"], "The filtered project listing is incomplete")
        require(snapshot["projects"] or value["state"].get("emptyResult") is True,
                "The filtered project listing did not confirm a result")
        for row in snapshot["projects"]:
            previous = rows.get(row["projectPageId"])
            if previous is None or len(row["name"]) > len(previous["name"]):
                rows[row["projectPageId"]] = row
        require(len(rows) <= MAX_PROJECTS, "Project directory exceeds its size limit")
        for target in snapshot["pagination"]:
            if target not in visited and target not in pending:
                pending.append(target)
    return {"projects": list(rows.values()), "complete": True, "source": INDEX_PATH,
            "statusField": STATUS_FIELD, "excludedStatus": CLOSED_STATUS,
            "includedStatuses": statuses, "pageCount": len(visited), "bounded": False}


def fetch_projects():
    import nexvia_create as creator
    from playwright.sync_api import sync_playwright
    with sync_playwright() as playwright:
        browser = playwright.chromium.connect_over_cdp("http://127.0.0.1:9222", timeout=15000)
        contexts = [context for context in browser.contexts if any(
            page.url.startswith(ORIGIN + "/staff/") and "/login" not in urlsplit(page.url).path
            for page in context.pages)]
        require(contexts, "Nexvia sign-in is required for project refresh")
        with creator.quote_browser_context(browser, contexts[0]) as owned:
            page = owned.new_page()
            counter, current = {"posts": 0}, {"plan": None}
            page.route("**/*", lambda route: scoped_route(route, current["plan"], counter))
            response = page.goto(ORIGIN + INDEX_PATH, wait_until="domcontentloaded", timeout=30000)
            require(response and response.status == 200 and page.url in {ORIGIN + INDEX_PATH, ORIGIN + INDEX_PATH + "/"},
                    "Project listing redirected or is unavailable")
            page.locator('select[name="form[status][]"]').wait_for(state="attached", timeout=5000)
            plan = native_search_plan(page.evaluate(NATIVE_SEARCH_JS))
            current["plan"] = plan
            with page.expect_navigation(wait_until="domcontentloaded", timeout=30000) as navigation:
                page.evaluate(APPLY_SEARCH_JS, plan["statuses"])
            require(counter["posts"] == 1 and navigation.value and navigation.value.status == 200
                    and page.url in {ORIGIN + INDEX_PATH, ORIGIN + INDEX_PATH + "/"},
                    "The native project filter search did not finish")
            first = True
            def read_page(url):
                nonlocal first
                if first:
                    first = False
                else:
                    result = page.goto(url, wait_until="domcontentloaded", timeout=30000)
                    require(result and result.status == 200 and listing_url(page.url) == listing_url(url),
                            "Project pagination redirected or is unavailable")
                try:
                    page.locator('a[href*="/staff/project/"][href*="/modify"]').first.wait_for(state="attached", timeout=5000)
                except Exception:
                    pass
                return {"html": page.content(), "state": page.evaluate(NATIVE_SEARCH_JS)}
            return collect_open_projects(read_page, plan["statuses"], plan["mode"])


def read_object(path, missing=None):
    try:
        descriptor = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
        with os.fdopen(descriptor, "rb") as stream:
            require(stat.S_ISREG(os.fstat(stream.fileno()).st_mode), "Expected a regular cache file")
            raw = stream.read(MAX_BYTES + 1)
        require(len(raw) <= MAX_BYTES, "Saved project cache exceeds its size limit")
        value = json.loads(raw)
        require(isinstance(value, dict), "Saved project cache is invalid")
        return value
    except FileNotFoundError:
        return missing
    except (OSError, ValueError) as error:
        raise ProjectRefreshError("Saved project cache is unavailable or invalid") from error


def atomic_json(path, value):
    raw = json.dumps(value, ensure_ascii=True, indent=2, allow_nan=False).encode()
    require(len(raw) <= MAX_BYTES, "Saved project cache exceeds its size limit")
    descriptor, temporary = tempfile.mkstemp(prefix=".nexvia-projects-", dir=path.parent)
    try:
        with os.fdopen(descriptor, "wb") as stream:
            os.fchmod(stream.fileno(), 0o600)
            stream.write(raw)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
        directory = os.open(path.parent, os.O_RDONLY | getattr(os, "O_DIRECTORY", 0))
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def refresh_if_due(projects_path=PROJECTS, state_path=None, now=None,
                   interval_seconds=REFRESH_SECONDS, fetcher=None, force=False):
    projects_path = Path(projects_path)
    state_path = Path(state_path) if state_path is not None else projects_path.with_name("nexvia-project-refresh.json")
    now = time.time() if now is None else now
    require(type(now) in {int, float} and math.isfinite(now) and now >= 0, "Invalid project refresh time")
    require(type(interval_seconds) is int and 30 <= interval_seconds <= 86400, "Invalid project refresh interval")
    existing = read_object(projects_path, {"projects":[]})
    cached = project_rows(existing.get("projects"))
    count = selection_count(existing)
    descriptor = os.open(state_path.with_suffix(".lock"), os.O_CREAT | os.O_RDWR | getattr(os, "O_NOFOLLOW", 0), 0o600)
    try:
        try:
            fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return {"status":"busy", "projectCount":count, "warning":None}
        # Another completed refresh may have replaced the cache before this lock.
        existing = read_object(projects_path, {"projects":[]})
        cached = project_rows(existing.get("projects"))
        count = selection_count(existing)
        state = read_object(state_path, {})
        next_attempt = state.get("nextAttemptAt", 0)
        if not force and type(next_attempt) in {int, float} and next_attempt > now:
            succeeded = state.get("lastAttemptSucceeded")
            if type(succeeded) is not bool:
                # Older state files did not record attempt outcome explicitly.
                attempt, success = state.get("lastAttemptAt"), state.get("lastSuccessAt")
                succeeded = (type(attempt) in {int, float} and type(success) in {int, float}
                             and math.isfinite(attempt) and math.isfinite(success) and success >= attempt)
            return {"status":"fresh" if succeeded else "retained_cache",
                    "projectCount":count, "warning":state.get("warning")}
        # Persist a short failure backoff before I/O. Only a committed capture
        # earns the full daily interval, so a transient outage can recover today.
        state.update(version=1, lastAttemptAt=now, nextAttemptAt=now+min(interval_seconds, RETRY_SECONDS),
                     lastAttemptSucceeded=False)
        atomic_json(state_path, state)
        try:
            capture = (fetcher or fetch_projects)()
            require(isinstance(capture, dict) and type(capture.get("complete")) is bool,
                    "Project discovery did not confirm its capture scope")
            observed = project_rows(capture.get("projects"))
            if "statusField" in capture:
                updated = build_open_snapshot(existing, capture, now)
                merged = project_rows(updated["openProjects"])
            else:
                # Old callers may still refresh historical names. They cannot
                # replace or renew a separately verified selection snapshot.
                require(observed, "Project discovery returned no accessible projects")
                merged = observed if capture["complete"] else {**cached, **observed}
                require(len(merged) <= MAX_PROJECTS, "Project directory exceeds its size limit")
                updated = dict(existing)
                updated.update(projects=sorted(merged.values(), key=lambda row:(row["name"].casefold(),row["projectPageId"])),
                               refreshedAt=datetime.fromtimestamp(now, timezone.utc).isoformat(),
                               refreshSource=INDEX_PATH,
                               snapshotCompleteness="complete" if capture["complete"] else "unverified")
                if "openProjectScope" in existing:
                    # Preserve all historical IDs supporting the existing open
                    # snapshot, even when a legacy complete exporter omits one.
                    validate_open_scope(existing["openProjectScope"])
                    preserved = {**cached, **observed, **project_rows(existing.get("openProjects"))}
                    require(len(preserved) <= MAX_PROJECTS, "Project directory exceeds its size limit")
                    updated["projects"] = sorted(preserved.values(),
                                                 key=lambda row:(row["name"].casefold(),row["projectPageId"]))
            atomic_json(projects_path, updated)
            warning = None if capture["complete"] else "Project listing completeness is not verified; earlier cached projects were retained."
        except Exception:
            warning = "Project refresh is unavailable; the previous project cache was retained."
            state["warning"] = warning
            atomic_json(state_path, state)
            return {"status":"retained_cache", "projectCount":count, "warning":warning}
        state.update(lastSuccessAt=now, lastAttemptSucceeded=True,
                     nextAttemptAt=now+interval_seconds, warning=warning)
        # The cache is already committed. A state write failure must not falsely
        # report that the preceding cache was retained.
        try:
            atomic_json(state_path, state)
        except OSError:
            warning = "Project choices were refreshed; refresh status could not be saved."
        return {"status":"updated", "projectCount":selection_count(updated), "warning":warning}
    finally:
        os.close(descriptor)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="Refresh if the daily interval has elapsed")
    parser.add_argument("--force", action="store_true", help="Read the native listing immediately")
    parser.add_argument("--output", type=Path, default=PROJECTS)
    parser.add_argument("--state", type=Path)
    args = parser.parse_args()
    if not args.refresh and not args.force:
        print("Use --refresh to update project choices from the existing NAS Nexvia sign-in.")
        return 0
    outcome = refresh_if_due(args.output, args.state, force=args.force)
    print("Project refresh:", outcome["status"], "—", outcome["projectCount"], "cached project(s).")
    if outcome["warning"]:
        print(outcome["warning"])
    return int(outcome["status"] in {"retained_cache", "busy"})


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except ProjectRefreshError:
        raise SystemExit("Project refresh could not finish; the previous project cache was retained.")
