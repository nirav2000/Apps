import {verify} from "./firebase-auth.mjs";
import {createRecordingHandler} from "./handler.mjs";
export default {fetch(request,env){if(!env.RECORDINGS||!env.OWNER_UID)return new Response("Not configured",{status:503});return createRecordingHandler({bucket:env.RECORDINGS,authorize:async req=>(await verify(req,"kk-syllabus"))===env.OWNER_UID})(request)}};
