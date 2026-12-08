import fs from 'node:fs';
import {Resvg} from '@resvg/resvg-js';
const ids=["bubble-lab","tang-math","ofs-pupil-viewer","cbdfb","unlocking-latin"];
for(const id of ids){const root=new URL('../icons/'+id+'/',import.meta.url);for(const [size,mask] of [[180,false],[192,false],[512,false],[512,true]]){const source=fs.readFileSync(new URL('icon-v1'+(mask?'-maskable':'')+'.svg',root),'utf8');const out=new Resvg(source,{fitTo:{mode:'width',value:size}}).render().asPng();if(out.readUInt32BE(16)!==size||out.readUInt32BE(20)!==size)throw Error('Wrong dimensions');fs.writeFileSync(new URL('icon-v1-'+(mask?'maskable-':'')+size+'.png',root),out);}}

// Owner supplied Orley Farm crest, cropped from the original logo (not redrawn).
{const root=new URL('../icons/ofs-pupil-viewer/',import.meta.url);for(const [size,mask] of [[180,false],[192,false],[512,false],[512,true]]){const source=fs.readFileSync(new URL('icon-v2'+(mask?'-maskable':'')+'.svg',root),'utf8');const out=new Resvg(source,{fitTo:{mode:'width',value:size}}).render().asPng();if(out.readUInt32BE(16)!==size||out.readUInt32BE(20)!==size)throw Error('Wrong OFS dimensions');fs.writeFileSync(new URL('icon-v2-'+(mask?'maskable-':'')+size+'.png',root),out);}}
