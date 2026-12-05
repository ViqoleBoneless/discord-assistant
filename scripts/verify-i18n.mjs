import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
if(!process.env.STUDIO_PLAYWRIGHT) throw Error('Set STUDIO_PLAYWRIGHT to Playwright index.mjs');
const {chromium}=await import(pathToFileURL(process.env.STUDIO_PLAYWRIGHT).href);
import assert from 'node:assert/strict';
import fs from 'node:fs';
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const app=pathToFileURL(resolve('DiscordAsistan.html')).href;
const sitePath=resolve('../Awebsite/index.html');
const site=fs.existsSync(sitePath) ? pathToFileURL(sitePath).href : null;
const results=[];fs.mkdirSync('qa-results/i18n',{recursive:true});
for(const [country,locale,expected] of [['TR','en-US','tr'],['DE','tr-TR','en']]){
 const ctx=await browser.newContext({locale,timezoneId:'UTC'});
 await ctx.route('https://api.country.is/**',r=>r.fulfill({json:{country}}));
 if (site) {
   const page=await ctx.newPage();
   await page.goto(site);
   await page.waitForFunction(()=>!document.documentElement.hasAttribute('data-language-loading'));
   assert.equal(await page.locator('html').getAttribute('lang'),expected);
   results.push('Website country '+country+' overrides browser '+locale);
 }
 await ctx.addInitScript(country=>{window.isTauri=true;window.__TAURI_INTERNALS__={invoke:async c=>c==='system_region'?country:[]};},country);
 const p=await ctx.newPage();await p.goto(app);await p.waitForSelector('#loginToken');assert.equal(await p.locator('html').getAttribute('lang'),expected);results.push('Windows region '+country+' overrides browser '+locale);await ctx.close();
}
if (site) {
const ctx=await browser.newContext({locale:'en-US'});await ctx.route('https://api.country.is/**',r=>r.abort());const p=await ctx.newPage();await p.goto(site);await p.waitForFunction(()=>!document.documentElement.hasAttribute('data-language-loading'));assert.equal(await p.locator('html').getAttribute('lang'),'en');
for(const width of [375,768,1200])for(const lang of ['en','tr']){await p.setViewportSize({width,height:810});await p.getByRole('button',{name:lang==='tr'?'Türkçe':'English',exact:true}).click();await p.waitForTimeout(50);let bad=await p.evaluate(()=>[...document.querySelectorAll('header a,header button,.hero h1,.hero p,.hero .button')].filter(e=>e.getClientRects().length).filter(e=>{let r=e.getBoundingClientRect();return r.left< -1||r.right>innerWidth+1}).map(e=>e.textContent));assert.deepEqual(bad,[],`site ${width} ${lang}`);await p.screenshot({path:`qa-results/i18n/site-${width}-${lang}.png`});}results.push('Website offline fallback and TR/EN layouts: 375, 768, 1200 px');await ctx.close();
}
{
const ctx=await browser.newContext({locale:'en-US'});const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto(app);await p.locator('#loginToken').fill('fixture-do-not-send');await p.getByRole('button',{name:'Türkçe',exact:true}).click();assert.equal(await p.locator('#loginToken').inputValue(),'fixture-do-not-send');await p.getByRole('button',{name:'English',exact:true}).click();await p.waitForFunction(()=>document.querySelector('.loginSubmit').textContent.includes('Sign in'));assert.equal(await p.locator('.loginAdvanced select').inputValue(),'Kullanıcı hesabı');await p.getByRole('button',{name:'Continue without an account',exact:true}).click();
await p.keyboard.press('Control+k');await p.locator('.commandPalette input').fill('Settings');await p.keyboard.press('Enter');await p.waitForFunction(()=>document.querySelector('.settingsStudio'));
await p.getByRole('button',{name:'Türkçe',exact:true}).click();assert.ok(await p.locator('.settingsStudio h1').textContent()==='Ayarlar');await p.getByRole('button',{name:'English',exact:true}).click();
for(const width of [760,1200]){await p.setViewportSize({width,height:width===760?580:810});await p.screenshot({path:`qa-results/i18n/settings-${width}.png`});assert.ok(await p.evaluate(()=>document.querySelector('.languageSwitch').getBoundingClientRect().right<=innerWidth));}
await p.setViewportSize({width:1200,height:810});await p.locator('[data-tool="Webhook Studio"]').click();await p.waitForSelector('textarea');const area=p.locator('textarea').first();await area.fill('Ayarlar');assert.equal(await p.locator('.chatBody p').first().textContent(),'Ayarlar');await p.getByRole('button',{name:'Türkçe',exact:true}).click();await p.getByRole('button',{name:'English',exact:true}).click();assert.equal(await area.inputValue(),'Ayarlar');assert.equal(await p.locator('.chatBody p').first().textContent(),'Ayarlar');assert.deepEqual(errors,[]);results.push('App: token, option values, active screen, English search and user content preserved; 760/1200 px');await ctx.close();
}
console.log(results.join('\n'));fs.writeFileSync('qa-results/i18n/results.json',JSON.stringify(results,null,2));await browser.close();
