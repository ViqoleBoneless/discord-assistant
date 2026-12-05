export function validateComponents(input:unknown):unknown[]{
 let count=0,total=0;const ids=new Set<number>();
 const url=(u:unknown)=>{if(typeof u!=="string")throw Error("Bileşen medya adresi eksik.");const v=new URL(u);if(v.protocol!=="https:"||v.username||v.password)throw Error("Bileşenlerde HTTPS adresi kullan.");};
 const visit=(v:any,parent=0):void=>{if(!v||typeof v!=="object"||++count>40)throw Error("En çok 40 bileşen kullanılabilir.");const keys:Record<number,string[]>={1:["type","id","components"],2:["type","id","style","label","url","disabled","emoji"],9:["type","id","components","accessory"],10:["type","id","content"],11:["type","id","media","description","spoiler"],12:["type","id","items"],14:["type","id","divider","spacing"],17:["type","id","components","accent_color","spoiler"]};
 if(!keys[v.type]||Object.keys(v).some(k=>!keys[v.type].includes(k)))throw Error("Yalnızca desteklenen sunum bileşenleri ve bağlantı düğmeleri kullanılabilir.");
 if(v.id!==undefined&&(!Number.isSafeInteger(v.id)||v.id<0||v.id>2147483647))throw Error("Bileşen kimliği geçersiz.");
 if(v.id>0){if(ids.has(v.id))throw Error("Bileşen kimlikleri yinelenemez.");ids.add(v.id);}
 for(const key of ['disabled','spoiler','divider'])if(v[key]!==undefined&&typeof v[key]!=="boolean")throw Error("Bileşen seçeneği true veya false olmalı.");
 if(v.type===10){if(typeof v.content!=="string"||!v.content||v.content.length>4000)throw Error("Metin bileşeni 1–4000 karakter olmalı.");total+=v.content.length;}
 if(v.type===2){if(parent!==1&&parent!==9||v.style!==5||typeof v.label!=="string"||!v.label||v.label.length>80)throw Error("Yalnızca satır veya bölüm içindeki bağlantı düğmeleri desteklenir.");url(v.url);}
 if(v.type===11){if(parent!==9)throw Error("Küçük görsel bir bölümün aksesuarı olmalı.");url(v.media?.url);}
 if(v.type===12){if(!Array.isArray(v.items)||v.items.length<1||v.items.length>10)throw Error("Galeri 1–10 görsel içermeli.");for(const item of v.items){url(item.media?.url);if(item.description!==undefined&&(typeof item.description!=="string"||item.description.length>1024))throw Error("Galeri açıklaması çok uzun.");}}
 if(v.type===14&&v.spacing!==undefined&&![1,2].includes(v.spacing))throw Error("Ayırıcı aralığı geçersiz.");
 if(v.type===17&&v.accent_color!=null&&(!Number.isInteger(v.accent_color)||v.accent_color<0||v.accent_color>0xffffff))throw Error("Kapsayıcı rengi geçersiz.");
 if([1,9,17].includes(v.type)){if(!Array.isArray(v.components)||!v.components.length)throw Error("Bileşen alt öğeleri eksik.");if(v.type===17&&parent!==0||v.type===1&&v.components.length>5||v.type===9&&v.components.length>3)throw Error("Bileşen yerleşimi geçersiz.");for(const child of v.components){if(v.type===1&&child.type!==2||v.type===9&&child.type!==10||v.type===17&&![1,9,10,12,14].includes(child.type))throw Error("Bileşen bu konuma yerleştirilemez.");visit(child,v.type);}if(v.type===9){if(!v.accessory||![2,11].includes(v.accessory.type))throw Error("Bölüm aksesuarı eksik.");visit(v.accessory,9);}}
 };
 if(!Array.isArray(input)||!input.length)throw Error("Components V2 dizisi bekleniyor.");for(const v of input){if(![1,9,10,12,14,17].includes(v?.type))throw Error("Üst düzey bileşen desteklenmiyor.");visit(v);}if(total>4000)throw Error("Toplam bileşen metni 4000 karakteri aşıyor.");return input;
}
