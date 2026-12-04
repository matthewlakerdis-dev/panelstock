import {requireCondition as check} from './security.js';
export function scheduleAdminComments(input,existing={},actor={}){
 const previous=existing.adminComments||'';
 if(input.adminComments===undefined)return previous;
 check(typeof input.adminComments==='string','Admin comments must be text');
 const value=input.adminComments.trim();
 check(value.length<=2000,'Admin comments must be 2000 characters or fewer');
 check(actor.isAdmin===true||value===previous,'Only an admin can change admin comments',403);
 return value;
}
