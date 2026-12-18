"""Read-only browser checks for direct manipulation, hover and responsive layouts."""
from pathlib import Path
from playwright.sync_api import sync_playwright
R=Path(__file__).resolve().parents[1]
URL='http://127.0.0.1:5058'
def fits(page,label):
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),label+' page overflow'
 for sel in ['.interactive-hero .hero-model-panel','.interactive-hero .hero-action-panel']:
  if page.locator(sel).is_visible():
   r=page.locator(sel).bounding_box();assert r['x']>=-1 and r['x']+r['width']<=page.viewport_size['width']+1,label+' '+sel
with sync_playwright() as p:
 browser=p.chromium.launch();page=browser.new_page(viewport={'width':1440,'height':1080});errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)));page.goto(URL,wait_until='networkidle');page.locator('#publicCamps .camp-card').first.wait_for();page.wait_for_timeout(650)
 # The draggable 3D relief model stays inside a compact panel.
 rect=page.locator('.hero-visual').first.bounding_box();assert rect['width']<=640 and rect['height']<=360,rect
 page.locator('.public-motion').click();assert page.locator('body').evaluate("b=>b.classList.contains('motion-paused')")
 page.locator('#hero-tab-1').click();page.locator('#heroStepContent h2').get_by_text('Verified needs.',exact=False).wait_for();assert page.locator('#hero-tab-1').get_attribute('aria-selected')=='true'
 page.locator('#hero-tab-1').focus();page.keyboard.press('ArrowRight');assert page.locator('#hero-tab-2').get_attribute('aria-selected')=='true'
 canvas=page.locator('.interactive-hero .terrain-canvas');before=canvas.evaluate('(c)=>c.toDataURL()')
 page.locator('.interactive-hero [aria-label="Rotate model right"]').click();assert canvas.evaluate('(c)=>c.toDataURL()')!=before
 bounds=canvas.bounding_box();x=bounds['x']+bounds['width']*.45;y=bounds['y']+bounds['height']*.55
 before=canvas.evaluate('(c)=>c.toDataURL()');page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+55,y+15,steps=8);page.mouse.up();assert canvas.evaluate('(c)=>c.toDataURL()')!=before
 page.locator('.interactive-hero [aria-label="Reset model view"]').click()
 page.locator('.approach-card .detail-toggle').first.click();assert page.locator('#process-detail-0').is_visible()
 page.locator('.approach-card .detail-toggle').first.click();assert page.locator('#process-detail-0').is_hidden()
 # Resume motion to test hover transitions; reduced-motion is tested separately.
 page.locator('.public-motion').click();card=page.locator('.portal-grid button').first;card.hover();page.wait_for_timeout(350);assert float(card.locator('.portal-features').evaluate('(e)=>getComputedStyle(e).opacity'))>.9
 button=page.locator('.hero-actions .btn-primary');button.hover();page.wait_for_timeout(250);assert button.evaluate('(e)=>getComputedStyle(e).transform')!='none'
 for width in [320,375,390,768,1024,1440,1920]:
  page.set_viewport_size({'width':width,'height':900});page.wait_for_timeout(120);fits(page,'public '+str(width))
  if width<=900:
   page.locator('#publicMenuToggle').click();assert page.locator('#publicMobileMenu').is_visible();page.keyboard.press('Escape');assert page.locator('#publicMobileMenu').is_hidden()
 page.set_viewport_size({'width':1440,'height':1080});page.goto(URL,wait_until='networkidle');page.wait_for_timeout(650);page.screenshot(path=str(R/'docs/Frontend_Preview.png'));page.screenshot(path=str(R/'docs/Portal_public.png'),full_page=True)
 page.set_viewport_size({'width':390,'height':844});page.wait_for_timeout(150);page.screenshot(path=str(R/'docs/Portal_mobile_public.png'),full_page=True)
 print('PASS compact canvas, process tabs, keyboard, rotate/reset, drag, accordions, hover and public widths 320–1920',flush=True)
 page.set_viewport_size({'width':1440,'height':1080});page.locator('#publicLogin').click();page.locator('[name=username]').fill('family');page.locator('[name=password]').fill('Flood@360Demo');page.locator('#modalForm button[type=submit]').click();page.locator('#metrics .metric-card').first.wait_for()
 for width in [320,375,768,1024,1440]:
  page.set_viewport_size({'width':width,'height':900});page.wait_for_timeout(150)
  if width<=900:page.locator('#menuToggle').click()
  page.locator('#nav [data-page=familyRequest]').click();page.locator('#requestLines select').wait_for();fits(page,'family request '+str(width))
  box=page.locator('#familyRequestForm').bounding_box();assert box['x']>=0 and box['x']+box['width']<=width,box
 print('PASS family request form layouts at 320, 375, 768, 1024 and 1440',flush=True)
 assert not errors,errors
 browser.close()
 reduced=browser=None
 with p.chromium.launch() as browser:
  context=browser.new_context(reduced_motion='reduce');page=context.new_page();page.goto(URL,wait_until='networkidle');assert page.locator('body').evaluate("b=>b.classList.contains('motion-paused')");page.locator('#hero-tab-2').click();assert page.locator('#hero-tab-2').get_attribute('aria-selected')=='true';context.close()
 print('PASS reduced-motion controls remain usable; no JavaScript errors',flush=True)
