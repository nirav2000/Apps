import fs from 'node:fs';

const registry=JSON.parse(fs.readFileSync(new URL('./registry.json',import.meta.url),'utf8'));
const outputs={
  'app-monitor':'app-monitor.webmanifest',
  'pwa-lab':'lab.webmanifest',
  'my-apps':'my-apps.webmanifest',
  'french-reveal':'../../french-reveal/manifest.webmanifest',
  'translation-lab':'translation-lab.webmanifest',
  'nvr':'nvr.webmanifest',
  'gp-sites':'gp-sites.webmanifest',
  'bubble-lab':'bubble-lab.webmanifest',
  'tang-math':'tang-math.webmanifest',
  'ofs-pupil-viewer':'ofs-pupil-viewer.webmanifest',
  'cbdfb':'cbdfb.webmanifest',
  'unlocking-latin':'unlocking-latin.webmanifest',
  'maths-coding-guides':'maths-coding-guides.webmanifest'
};
function manifest(app){
  return {
    name:app.name,
    short_name:app.short_name,
    id:app.id||app.start_url,
    start_url:app.start_url,
    scope:app.scope,
    display:app.display||'standalone',
    background_color:app.background_color||'#ffffff',
    theme_color:app.theme_color||'#ffffff',
    ...(app.description?{description:app.description}:{}),
    icons:app.icons||[]
  };
}
let failed=false;
for(const [id,file] of Object.entries(outputs)){
  const app=registry.apps?.[id];
  if(!app)throw new Error('Registry missing '+id);
  const expected=JSON.stringify(manifest(app),null,2)+'\n';
  const url=new URL('./'+file,import.meta.url);
  if(process.argv.includes('--check')){
    const actual=fs.readFileSync(url,'utf8');
    // Validate every new, centrally hosted PNG directly from its header.
    for(const icon of app.icons||[]){
      if(icon.type!=='image/png'||!icon.src.startsWith('/Apps/'))continue;
      const png=fs.readFileSync(new URL('../../'+icon.src.slice('/Apps/'.length),import.meta.url));
      const [w,h]=icon.sizes.split('x').map(Number);
      if(png.length<24||png.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||png.readUInt32BE(16)!==w||png.readUInt32BE(20)!==h)throw Error('Invalid PNG or icon dimensions: '+icon.src);
    }
    if(actual!==expected){console.error(file+' is not generated from registry.json');failed=true}
  }else{
    fs.writeFileSync(url,expected);
    console.log('Wrote '+file);
  }
}
if(failed)process.exit(1);
