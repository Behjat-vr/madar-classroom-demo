"use strict";
// Same-origin, authenticated adapter for the web scene and a future game client.
class GameLesson {
  constructor(base="/api/school/reference") { this.base=base; }
  async request(body) {
    const response=await fetch(this.base,body ? {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),credentials:"same-origin",signal:AbortSignal.timeout(20000)} :
      {cache:"no-store",credentials:"same-origin",signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Object.assign(Error("lesson-request"),{status:response.status});
    return response.json();
  }
  resume(){return this.request();}
  turn(command){return this.request(command);}
}
