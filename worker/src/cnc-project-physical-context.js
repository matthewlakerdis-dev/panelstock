// Project-only corrections retain the original physical/assembly identity.
// Neither a browser field nor a loose pointer can authorize that identity: the
// exact document must also belong to the immutable administrator receipt.
export const CNC_PROJECT_PHYSICAL_PREFIX='cnc-project-physical:';
export function readCncProjectPhysicalContext(store,panel,physicalSignature){
 const context=store.read(CNC_PROJECT_PHYSICAL_PREFIX+panel.id,null);
 if(context?.schemaVersion!==1||context.panelId!==panel.id||context.physicalSignature!==physicalSignature||!/^[a-f0-9]{64}$/.test(context.assemblyPhysicalSignature||''))return null;
 const receipt=store.read('cnc-order-project-correction:'+context.correctionId,null);
 if(!receipt||receipt.by!==context.by||receipt.at!==context.at||!receipt.result?.summary?.panelIds?.includes(panel.id)||JSON.stringify(receipt.physicalContexts?.[panel.id])!==JSON.stringify(context))return null;
 return context;
}
