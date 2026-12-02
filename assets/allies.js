'use strict';
const api = supabase.createClient('https://lgbiulmpxqkneulkxbfs.supabase.co', 'sb_publishable_NFdQ-I1JvvUnxrQG1idZQQ_x2LN582b');
const byId=id=>document.getElementById(id);
let mode='login', currentUser=null, application=null, busy=false, recovering=false, generation=0;
const fields=['profile_type','display_name','contact_name','region','credential','institution'];
const labels={pending:'Pendiente de revisión',requires_info:'Necesita información adicional',approved:'Incorporación aprobada',rejected:'Solicitud no aprobada',suspended:'Incorporación suspendida'};
function message(text,error=false){byId('message').textContent=text;byId('message').className=error?'error':'';}
function setMode(value){mode=value;byId('login-tab').setAttribute('aria-pressed',value==='login');byId('signup-tab').setAttribute('aria-pressed',value==='signup');byId('auth-title').textContent=value==='login'?'Accede a tu cuenta':'Crea tu cuenta de aliado';byId('auth-submit').textContent=value==='login'?'Entrar':'Crear cuenta';byId('password').autocomplete=value==='login'?'current-password':'new-password';byId('privacy-row').hidden=value!=='signup';byId('account-consent').required=value==='signup';byId('signup-info').hidden=value!=='signup';message('');}
async function action(button,fn){if(busy)return;busy=true;button.disabled=true;message('');try{await fn()}catch(e){message(e.message||'No se pudo completar. Revisa la conexión y vuelve a intentarlo.',true)}finally{busy=false;button.disabled=false}}
function requirements(){const type=byId('profile_type').value;byId('credential-label').textContent=['centro','aseguradora'].includes(type)?'Número de permiso sanitario o autorización':'Número de registro profesional';byId('requirements').textContent={medico:'Se contrastará el registro profesional y, cuando corresponda, la habilitación y especialidad.',enfermero:'Indica el registro de tu titulación y la institución emisora.',paramedico:'Indica el registro correspondiente a tu formación y la entidad emisora; un curso aislado no acredita automáticamente el ejercicio profesional.',centro:'El permiso debe corresponder al centro y la sede indicados. El representante deberá acreditar sus facultades.',aseguradora:'Se verificará la autorización de la entidad ante SUDEASEG y las facultades del representante.'}[type];}
async function load(){const v=++generation;byId('dashboard').hidden=true;byId('application-fields').disabled=true;const {data,error}=await api.auth.getUser();if(v!==generation)return;if(error||!data.user){currentUser=null;application=null;byId('auth').hidden=false;byId('logout').hidden=true;byId('application-form').reset();return;}currentUser=data.user;byId('auth').hidden=true;byId('logout').hidden=false;if(recovering)return;const r=await api.from('ally_applications').select('*').eq('user_id',currentUser.id).maybeSingle();if(v!==generation)return;if(r.error)throw r.error;application=r.data;byId('account-email').textContent=currentUser.email;byId('dashboard').hidden=false;byId('application-status').textContent=application?labels[application.status]:'Sin solicitud enviada';byId('review-note').textContent=application?.review_notes||'';byId('status-explanation').textContent=application?'La decisión se refiere a tu incorporación a REFUA. No concede acceso a datos clínicos.':'Completa tu perfil para solicitar la incorporación.';byId('application-form').reset();if(application)for(const field of fields)byId(field).value=application[field]||'';byId('application-fields').disabled=!!application&&!['pending','requires_info'].includes(application.status);byId('save-application').textContent=application?'Actualizar y enviar a revisión':'Enviar solicitud';byId('withdraw').hidden=!application;byId('approved-tools').hidden=application?.status!=='approved';if(application?.status==='approved')await loadApprovedTools(v);requirements();}
byId('login-tab').onclick=()=>setMode('login');byId('signup-tab').onclick=()=>setMode('signup');byId('profile_type').onchange=requirements;
byId('auth-form').onsubmit=event=>{event.preventDefault();action(byId('auth-submit'),async()=>{const email=byId('email').value.trim(),password=byId('password').value;if(mode==='signup'){const settings=await fetch(api.supabaseUrl+'/auth/v1/settings',{headers:{apikey:api.supabaseKey}}).then(r=>{if(!r.ok)throw Error('No se pudo verificar la disponibilidad del registro.');return r.json()});if(settings.disable_signup)throw Error('La creación de cuentas aún no está habilitada. El equipo de REFUA debe activar el registro. Si ya tienes cuenta, puedes iniciar sesión.');const {data,error}=await api.auth.signUp({email,password,options:{emailRedirectTo:'https://refua.com.ve/aliados.html'}});if(error)throw error;byId('password').value='';if(data.session)await load();else message('Si el correo puede registrarse, recibirás un mensaje de confirmación. Revisa también spam. Después vuelve aquí e inicia sesión.');}else{const {error}=await api.auth.signInWithPassword({email,password});if(error)throw Error('No se pudo entrar. Comprueba tu correo, contraseña y la confirmación del correo.');byId('password').value='';await load();}})};
byId('recover').onclick=()=>action(byId('recover'),async()=>{if(!byId('email').reportValidity()||!byId('email').value)throw Error('Escribe tu correo para recuperar la contraseña.');const {error}=await api.auth.resetPasswordForEmail(byId('email').value.trim(),{redirectTo:'https://refua.com.ve/aliados.html'});if(error)throw error;message('Si la cuenta puede recuperar el acceso, recibirás un correo con las instrucciones.');});
byId('recovery-form').onsubmit=e=>{e.preventDefault();action(e.submitter,async()=>{const {error}=await api.auth.updateUser({password:byId('new-password').value});if(error)throw error;byId('new-password').value='';recovering=false;byId('recovery').hidden=true;await load();message('Contraseña actualizada.');})};
byId('application-form').onsubmit=e=>{e.preventDefault();action(byId('save-application'),async()=>{if(!currentUser)throw Error('Inicia sesión de nuevo.');const payload=Object.fromEntries(fields.map(f=>[f,byId(f).value.trim()]));payload.consent_version='allies-2026-12-01';let q=application?api.from('ally_applications').update(payload).eq('user_id',currentUser.id):api.from('ally_applications').insert({...payload,user_id:currentUser.id});const {data,error}=await q.select('user_id');if(error)throw error;if(data?.length!==1)throw Error('No se guardó la solicitud. Actualiza el estado y vuelve a intentar.');await load();message('Solicitud guardada. Puedes consultar aquí la revisión.');})};
byId('refresh').onclick=()=>action(byId('refresh'),load);
byId('withdraw').onclick=()=>{if(!confirm('¿Retirar tu solicitud? Se eliminará el perfil presentado. Tu cuenta y el registro de decisiones se conservarán.'))return;action(byId('withdraw'),async()=>{const {data,error}=await api.from('ally_applications').delete().eq('user_id',currentUser.id).select('user_id');if(error)throw error;if(data?.length!==1)throw Error('No se pudo retirar. Actualiza el estado.');await load();message('Solicitud retirada.');})};
byId('logout').onclick=()=>action(byId('logout'),async()=>{const {error}=await api.auth.signOut();if(error)throw error;recovering=false;byId('recovery').hidden=true;await load();message('Sesión cerrada.');});
api.auth.onAuthStateChange((event)=>{if(event==='PASSWORD_RECOVERY'){recovering=true;byId('auth').hidden=true;byId('dashboard').hidden=true;byId('recovery').hidden=false;byId('logout').hidden=false;}if(event==='SIGNED_OUT'){generation++;currentUser=null;application=null;byId('dashboard').hidden=true;byId('application-form').reset();byId('auth').hidden=false;}});
requirements();load().catch(()=>message('No se pudo cargar tu espacio. Recarga la página para reintentar.',true));

async function loadApprovedTools(version){
  const [optInResult, directoryResult]=await Promise.all([
    api.from('ally_directory_opt_ins').select('user_id').eq('user_id',currentUser.id).maybeSingle(),
    api.rpc('list_approved_allies')
  ]);
  if(version!==generation)return;
  if(optInResult.error||directoryResult.error)throw optInResult.error||directoryResult.error;
  byId('directory-opt-in').checked=!!optInResult.data;
  const list=byId('directory-list');list.replaceChildren();
  if(!directoryResult.data?.length){list.textContent='Todavía no hay perfiles publicados.';return;}
  for(const entry of directoryResult.data){
    const item=document.createElement('article');item.className='directory-item';
    const name=document.createElement('strong');name.textContent=entry.display_name;
    const details=document.createElement('p');details.textContent=[entry.profile_type,entry.region,entry.institution].filter(Boolean).join(' · ');
    item.append(name,details);list.append(item);
  }
}
byId('directory-opt-in').onchange=event=>action(event.target,async()=>{
  if(!currentUser||application?.status!=='approved')throw Error('Tu solicitud debe estar aprobada.');
  const query=event.target.checked
    ?api.from('ally_directory_opt_ins').insert({user_id:currentUser.id})
    :api.from('ally_directory_opt_ins').delete().eq('user_id',currentUser.id);
  const {error}=await query;if(error){event.target.checked=!event.target.checked;throw error;}
  await loadApprovedTools(generation);
});
byId('lookup-form').onsubmit=event=>{
  event.preventDefault();
  if(!currentUser||application?.status!=='approved')return;
  let value=byId('lookup-code').value.trim();
  try{if(value.startsWith('http')){const url=new URL(value);if(url.hostname!=='refua.com.ve')throw Error();value=url.searchParams.get('id')||'';}}catch{message('Usa un enlace de REFUA o un código válido.',true);return;}
  if(!/^[A-Za-z0-9_-]{1,40}$/.test(value)){message('Código de ficha no válido.',true);return;}
  window.open('https://refua.com.ve/?id='+encodeURIComponent(value),'_blank','noopener,noreferrer');
};

async function showAvailableProviders(){
  try{
    const response=await fetch(api.supabaseUrl+'/auth/v1/settings',{headers:{apikey:api.supabaseKey}});
    if(!response.ok)return;
    const settings=await response.json();
    for(const provider of ['google','apple'])byId(provider+'-login').hidden=!settings.external?.[provider];
    byId('social-login').hidden=!settings.external?.google&&!settings.external?.apple;
  }catch{}
}
for(const provider of ['google','apple'])byId(provider+'-login').onclick=()=>action(byId(provider+'-login'),async()=>{
  const {error}=await api.auth.signInWithOAuth({provider,options:{redirectTo:'https://refua.com.ve/aliados.html'}});
  if(error)throw error;
});
showAvailableProviders();
