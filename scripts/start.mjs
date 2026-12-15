import {createApp} from '../server.mjs'
const mode=process.argv[2]||'web'
const port=Number(process.env.PORT||(mode==='team'?4318:4317))
const host=process.env.HOST||'127.0.0.1'
const server=createApp(undefined,{...process.env,CMCOMP_MODE:mode,TEAM_SERVER:process.env.TEAM_SERVER??(mode==='web'?'http://127.0.0.1:4318':'')})
server.listen(port,host,()=>console.log('CMComp '+mode+' http://'+host+':'+server.address().port))
for (const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>server.close())
