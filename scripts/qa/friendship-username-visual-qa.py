"""Actual Chromium exact private friendship handles, fictional loopback fixtures only."""
import json
import os
from pathlib import Path
import secrets
import subprocess
import time
import urllib.request
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[2]
OUT=Path(os.environ.get("QA_FRIENDSHIP_USERNAME_OUT",ROOT/"qa-artifacts"/"friendship-usernames"))
OUT.mkdir(parents=True,exist_ok=True)
PORT=int(os.environ.get("QA_FRIENDSHIP_USERNAME_PORT","3240"))
ORIGIN=f"http://127.0.0.1:{PORT}"
API=f"http://127.0.0.1:{PORT+1}"
env={**os.environ,"HOST":"127.0.0.1","PORT":str(PORT),"QA_API_PORT":str(PORT+1),
     "QA_FRIENDSHIPS":"true","QA_FRIENDSHIPS_USERNAME":"true","QA_RECOMMENDATIONS":"true",
     "NUXT_API_UPSTREAM":API,"NUXT_SOCKET_UPSTREAM":"","NUXT_PUBLIC_RECOMMENDATION_REALTIME_ENABLED":"false",
     "NUXT_TRUSTED_ORIGINS":ORIGIN,"NUXT_PUBLIC_TURNSTILE_ENABLED":"false",
     "NUXT_PUBLIC_TMDB_IMAGE_BASE":API+"/t/p","NUXT_APP_SECRET":secrets.token_urlsafe(48),
     "NUXT_SESSION_COOKIE_SECURE":"false","NODE_ENV":"production"}
results=[]
logs=[open(OUT/f"{name}.log","w") for name in ("fixture","app")]
processes=[subprocess.Popen(["node",file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT)
           for file,log in zip(("scripts/qa/collections-mock-api.ts",".output/server/index.mjs"),logs)]
def ready():
    for _ in range(150):
        try:
            urllib.request.urlopen(ORIGIN,timeout=1).close()
            return
        except Exception:time.sleep(.2)
    raise RuntimeError("Synthetic application did not become ready")
def block(route):
    u=urlparse(route.request.url)
    if f"{u.scheme}://{u.netloc}" in (ORIGIN,API,f"ws://127.0.0.1:{PORT}") or u.scheme in ("blob","data","about"):
        route.continue_()
    elif u.hostname=="fonts.googleapis.com":
        route.fulfill(status=200,content_type="text/css",body="")
    else:route.abort()
def hydrate(page):
    page.wait_for_function("""() => {const app=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(app)&&app.config.globalProperties?.$nuxt?.isHydrating!==true}""")
def labels(locale,file):
    raw=json.loads((ROOT/"i18n"/"locales"/locale/file).read_text())
    return {key:value.replace("{'@'}","@") if isinstance(value,str) else value for key,value in raw.items()}
def shot(page,prefix,phase,width,theme,locator):
    expect(locator).to_be_visible()
    expect(page.locator("html")).to_have_attribute("data-theme",theme)
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+2")
    assert locator.evaluate("el=>el.scrollWidth<=el.clientWidth+2")
    locator.scroll_into_view_if_needed()
    page.screenshot(path=str(OUT/f"{prefix}-{phase}.png"),full_page=True,animations="disabled")
try:
    ready()
    with sync_playwright() as p:
        browser=p.chromium.launch()
        for locale in ("pt-BR","en"):
            messages=labels(locale,"friendships.json")
            account=labels(locale,"account.json")
            for theme in ("dark","light"):
                for width,height in ((320,720),(390,844),(1440,900)):
                    prefix=f"{locale}-{theme}-{width}"
                    context=browser.new_context(viewport={"width":width,"height":height},color_scheme=theme,service_workers="block")
                    context.route("**/*",block)
                    context.add_cookies([{"name":"theme","value":theme,"url":ORIGIN},{"name":"moviemux-language","value":locale,"url":ORIGIN}])
                    assert context.request.post(API+"/qa/friendships/reset").status==204
                    login=context.request.post(ORIGIN+"/api/login",headers={"Origin":ORIGIN},data={"email":"demo@moviemux.test","password":"fictional-test-only"})
                    assert login.ok
                    page=context.new_page();page.set_default_timeout(15000)
                    errors=[];unexpected=[];lookups=[];writes=[]
                    page.on("pageerror",lambda err:errors.append(str(err)))
                    def observe(response):
                        path=urlparse(response.url).path
                        method=response.request.method
                        if path=="/api/friendships/lookup" and method=="POST":
                            lookups.append({"status":response.status,"body":response.request.post_data_json})
                        if path in ("/api/friendships/username/me","/api/friendships/requests/by-username") and method in ("PUT","POST"):
                            writes.append({"path":path,"status":response.status,"body":response.request.post_data_json})
                        if path.startswith("/api/friendships") and response.status>=400 and not (path=="/api/friendships/lookup" and response.status==404):
                            unexpected.append({"path":path,"status":response.status})
                    page.on("response",observe)
                    stage="unset"
                    try:
                        page.goto(ORIGIN+"/friends?view=CANDIDATES",wait_until="domcontentloaded");hydrate(page)
                        own=page.locator(".mm-own-friendship-username")
                        expect(own).to_contain_text(messages["usernameUnset"])
                        expect(own.locator(".mm-own-username-value")).to_have_count(0)
                        assert "demo@moviemux.test" not in own.inner_text()
                        shot(page,prefix,"unset",width,theme,own)
                        stage="own-setup"
                        own.locator(".mm-username-edit").click()
                        form=own.locator(".mm-username-form")
                        expect(form.locator("input")).to_be_focused()
                        form.locator("input").fill("@a")
                        expect(form.locator("button[type=submit]")).to_be_disabled()
                        form.locator("input").fill(" @CineQA ")
                        shot(page,prefix,"setup",width,theme,own)
                        with page.expect_response(lambda response:urlparse(response.url).path=="/api/friendships/username/me" and response.request.method=="PUT") as edit:
                            form.locator("button[type=submit]").click()
                        assert edit.value.status==200
                        assert edit.value.request.post_data_json=={"username":"cineqa"}
                        expect(own.locator(".mm-own-username-value")).to_have_text("@cineqa")
                        expect(own.locator(".mm-own-username-identity .mm-identity-badge-art")).to_have_count(2)
                        expect(own.locator(".mm-username-cooldown")).to_be_visible()
                        expect(own.locator(".mm-username-edit")).to_be_disabled()
                        shot(page,prefix,"own-receipt",width,theme,own)

                        stage="profile-own-handle"
                        page.goto(ORIGIN+"/profile",wait_until="domcontentloaded");hydrate(page)
                        page.get_by_role("button",name=account["myDetails"],exact=True).click()
                        profile=page.locator(".mm-profile-username")
                        expect(profile.locator(".mm-own-username-value")).to_have_text("@cineqa")
                        expect(profile.locator(".mm-username-edit")).to_be_disabled()
                        shot(page,prefix,"profile",width,theme,profile)

                        stage="exact-only lookup"
                        page.goto(ORIGIN+"/friends?view=CANDIDATES",wait_until="domcontentloaded");hydrate(page)
                        lookup=page.locator(".mm-friendship-username-lookup")
                        field=lookup.locator("input")
                        field.fill("@ou")
                        expect(lookup.locator("button[type=submit]")).to_be_disabled()
                        field.fill("outside")
                        page.wait_for_timeout(750)
                        assert not lookups,lookups
                        assert not lookup.locator(".mm-username-lookup-result").count()
                        with page.expect_response(lambda response:urlparse(response.url).path=="/api/friendships/lookup") as unavailable:
                            lookup.locator("button[type=submit]").click()
                        assert unavailable.value.status==404
                        expect(lookup.get_by_role("alert")).to_have_text(messages["usernameUnavailable"])
                        expect(lookup.locator(".mm-username-lookup-result")).to_have_count(0)
                        field.fill("@OutsideQA")
                        with page.expect_response(lambda response:urlparse(response.url).path=="/api/friendships/lookup") as found:
                            lookup.locator("button[type=submit]").click()
                        assert found.value.status==200
                        assert found.value.request.post_data_json=={"username":"outsideqa"}
                        result=lookup.locator(".mm-username-lookup-result")
                        expect(result).to_contain_text("Rafael Fora QA")
                        expect(result).to_contain_text("@outsideqa")
                        expect(result.locator(".mm-username-handle .mm-identity-badge-art")).to_have_count(2)
                        expect(result.locator(".mm-username-handle .mm-legacy-medal-compact")).to_have_count(1)
                        expect(result.locator(".mm-identity-badge-art")).to_have_count(2)
                        expect(page.locator(".mm-friend-card").filter(has_text="Rafael Fora QA")).to_have_count(0)
                        shot(page,prefix,"lookup",width,theme,lookup)
                        # Result is bound to exact input and cannot survive editing.
                        field.fill("different")
                        expect(result).to_have_count(0)
                        field.fill("outsideqa")
                        lookup.locator("button[type=submit]").click()
                        expect(result).to_be_visible()
                        assert len(writes)==1,writes
                        stage="explicit-request"
                        with page.expect_response(lambda response:urlparse(response.url).path=="/api/friendships/requests/by-username") as requested:
                            result.locator(".mm-username-request").click()
                        assert requested.value.status==201
                        assert requested.value.request.post_data_json=={"username":"outsideqa"}
                        expect(result).to_have_count(0)
                        expect(lookup.get_by_role("status")).to_have_text(messages["requestSuccess"])
                        page.get_by_role("tab",name=messages["outgoing"],exact=True).click()
                        expect(page.get_by_role("tabpanel").locator(".mm-friend-card").filter(has_text="Rafael Fora QA")).to_be_visible()
                        assert not errors,errors
                        assert not unexpected,unexpected
                        assert len(lookups)==3 and len(writes)==2,{"lookups":lookups,"writes":writes}
                        results.append({"case":prefix,"lookups":lookups,"writes":writes,"passed":True})
                        print(prefix,"PASS",flush=True)
                    except Exception as error:
                        try: page.screenshot(path=str(OUT/f"{prefix}-failure.png"),full_page=True,animations="disabled")
                        except Exception: pass
                        results.append({"case":prefix,"stage":stage,"error":str(error),"lookups":lookups,"writes":writes,"passed":False})
                        raise
                    finally:
                        context.close()
        browser.close()
finally:
    (OUT/"report.json").write_text(json.dumps(results,indent=2,ensure_ascii=False))
    for process in processes:process.terminate()
    for process in processes:
        try:process.wait(timeout=10)
        except subprocess.TimeoutExpired:process.kill()
    for log in logs:log.close()
