const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
(async()=>{
 const root=path.join(__dirname,'..');
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setContent(fs.readFileSync(path.join(root,'calibration.html'),'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''));
 for(const file of ['calibration-catalogue.js','calibration-calculation.js','calibration-autofill.js','calibration-form.js'])await page.addScriptTag({path:path.join(root,file)});
 await page.evaluate(()=>{document.querySelector('#calForm').hidden=false;document.querySelector('#calWorkspace').hidden=false;device.value='flowmeter';device.dispatchEvent(new Event('change'));});
 const field=n=>page.locator('#sheets [data-sheet="0"] [data-row="0"] [data-col="'+n+'"]');
 // Form 69 fixes the Flowmeter setpoints. Check the preset before testing editable STD cells.
 assert.equal(await field(1).isEditable(),false);
 assert.equal(await field(1).inputValue(),'2');
 assert.equal(await field(2).inputValue(),'');
 await page.evaluate(()=>{device.value='general';device.dispatchEvent(new Event('change'));});
 await field(1).fill('2');assert.equal(await field(2).inputValue(),'');assert.equal(await field(4).inputValue(),'');
 await page.evaluate(()=>{calibrationAutofillPreferences.standard=true;calibrationAutofillPreferences.device=true;});
 await field(1).fill('4');for(const n of [2,4,6])assert.equal(await field(n).inputValue(),'4');
 await field(3).fill('4.2');for(const n of [5,7])assert.equal(await field(n).inputValue(),'4.2');
 await field(5).fill('4.3');await field(3).fill('4.4');assert.equal(await field(5).inputValue(),'4.3');assert.equal(await field(7).inputValue(),'4.4');
 await field(2).fill('4.1');assert.equal(await field(4).inputValue(),'4.1');assert.equal(await field(6).inputValue(),'4.1');
 await page.evaluate(()=>{calibrationAutofillPreferences.standard=false;calibrationAutofillPreferences.device=false;});
 await field(1).fill('6');assert.equal(await field(4).inputValue(),'4.1');
 assert.deepEqual(errors,[]);assert.equal(await page.locator('#calAutofillSave').count(),1);
 console.log('Browser autofill checks passed: defaults off, independent propagation, manual overrides, disabling.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
