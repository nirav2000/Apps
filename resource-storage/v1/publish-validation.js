/* Client-side diagnostics only. Server-side publication checks remain authoritative. */
(function(root){
"use strict";
const format=n=>Number(n).toLocaleString("en-GB")+" bytes";
function checkSelection(file,i){
 if(!file||!Number.isSafeInteger(file.size)||file.size<1||file.size>1024**3)throw Error("Select a ZIP between 1 byte and 1 GiB.");
 if(!i||i.schema!==1)throw Error("Unsupported index schema. Select the matching resource-storage index JSON (schema 1).");
 if(typeof i.collection!=="string"||!/^rd-[a-z0-9][a-z0-9_-]{0,59}$/.test(i.collection))throw Error("Invalid index collection. It must begin rd-.");
 if(typeof i.version!=="string"||!/^[a-f0-9]{64}$/.test(i.version))throw Error("Invalid index version (expected a SHA-256 hash).");
 if(!Number.isSafeInteger(i.archiveSize)||i.archiveSize<1||i.archiveSize>1024**3)throw Error("Invalid archive size in the index.");
 if(i.archiveSize!==file.size)throw Error("Archive size mismatch.\nSelected: "+file.name+" ("+format(file.size)+")\nIndex expects: "+format(i.archiveSize)+"\nChoose the matching prepared ZIP, not the original capture ZIP or the pilot archive.");
 if(!i.entries||typeof i.entries!=="object"||Array.isArray(i.entries)||Object.keys(i.entries).length===0)throw Error("The index contains no resource entries.");
 return i;
}
root.ResourcePublishValidation=Object.freeze({checkSelection,format});
})(globalThis);
