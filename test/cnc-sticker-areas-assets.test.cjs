'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),mobile=fs.existsSync(path.join(root,'panelstock-app.modern.js')),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
test('the m²-only sticker helper is a blocking versioned script loaded after the parser and before the app',()=>{
 const scripts=[...html.matchAll(/<script\b([^>]*\bsrc=["']([^"']+)["'][^>]*)>/g)],areas=scripts.filter(match=>match[2].startsWith('cnc-sticker-areas.js?'));
 assert.equal(areas.length,1);assert.match(areas[0][2],/\bv=20261201\b/);assert.match(areas[0][2],/match-summary=20261201/);assert.match(areas[0][2],/collapsed-default=20261201/);assert.doesNotMatch(areas[0][1],/\b(?:async|defer)\b|\btype\s*=\s*["']module["']/i);
 const parser=scripts.find(match=>match[2].startsWith('cnc-sticker-parser.js?'));assert.ok(parser&&parser.index<areas[0].index);
 const appAt=mobile?html.indexOf('<script src="panelstock-app-loader.js?'):html.indexOf('var __defProp =');assert.ok(appAt>areas[0].index);
 assert.ok(fs.existsSync(path.join(root,'cnc-sticker-areas.js')));assert.equal(typeof require('../cnc-sticker-parser.js').extractAreasPdf,'function');
});
test('both scheduling upload forms use the m² helper while the legacy assembly helper remains available',()=>{
 const app=mobile?fs.readFileSync(path.join(root,'panelstock-app.modern.js'),'utf8'):html;
 assert.ok((app.match(/PanelStockCncStickerAreas\?\.View/g)||[]).length>=2);
 assert.doesNotMatch(app,/PanelStockCncStickerReview\?\.View/);
 assert.match(html,/<script src="cnc-sticker-review\.js\?/);assert.ok(fs.existsSync(path.join(root,'cnc-sticker-review.js')));
});
if(mobile)test('mobile loader and entry URLs request the updated CNC import app',()=>{
 const loader=fs.readFileSync(path.join(root,'panelstock-app-loader.js'),'utf8');
 assert.equal((loader.match(/sticker-area-only=20261201/g)||[]).length,2);
 assert.equal((loader.match(/cnc-default-stock=20261201/g)||[]).length,2);
 const cssVersion=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root,'tailwind.css'))).digest('hex').slice(0,12);
 assert.ok(html.includes('tailwind.css?v='+cssVersion),'the mobile stylesheet URL follows its generated content');
 assert.match(html,/panelstock-app-loader\.js\?[^"']*cnc-default-stock=20261201/);
 assert.match(html,/panelstock-app-loader\.js\?[^"']*sticker-area-only=20261201/);
});
