import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const CONTEXT_STOP_PERCENT = 70;
export const COORDINATOR_CHECKPOINT_PERCENT = 60;
export const COORDINATOR_CHECKPOINT_PROMPT = "Project coordinator context pressure. Ordinary tools and results are fenced. Call context_checkpoint once with intent, constraints, current assignments, worker lineage, unanswered mail, publication uncertainty, project-note locators and the next action. The host captures durable records. END THIS TURN; do not dispatch, publish or claim completion. This seat parks; no automatic restart.";
// Usage readings arrive with each model call, so a reading's age is the time the current model step has spent
// thinking and emitting its tool call. A 10s window refused every write that took longer to stream (hub-world #86
// looped through 166 handoffs on "telemetry is stale"). Five minutes still fails closed on a hung stream; the 70%
// cutoff's headroom covers one step's own output.
export const CONTEXT_READING_MAX_AGE_MS = 5 * 60 * 1000;
const CONTEXT_TIMESTAMP_SKEW_MS = 1000;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const runtimeSession = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
// Keep failed stop writes fenced across budget instances while the host is alive.
const unpersistedStops = new Map();
const unreconciledGenerations = new Map();
function identity(value) {
  if (!value || Object.keys(value).sort().join(",") !== "agentId,generation,projectId,sessionId" ||
      !uuid.test(value.agentId) || !uuid.test(value.projectId) ||
      typeof value.sessionId !== "string" || !runtimeSession.test(value.sessionId) ||
      !Number.isSafeInteger(value.generation) || value.generation < 1)
    throw new Error("Context monitoring needs the exact project, agent, session and positive generation.");
  return { projectId: value.projectId, agentId: value.agentId, sessionId: value.sessionId, generation: value.generation };
}
function generationBinding(supplied) {
  const { projectId, agentId, generation } = identity(supplied);
  return JSON.stringify({ projectId, agentId, generation });
}

export function contextBudgetReading(info) {
  if (!info || !Number.isSafeInteger(info.totalTokens) || info.totalTokens < 0 ||
      !Number.isSafeInteger(info.limit) || info.limit < 1)
    throw new Error("Live context occupancy and capacity are unavailable or invalid.");
  return { currentTokens: info.totalTokens, tokenLimit: info.limit,
    percent: info.totalTokens / info.limit * 100,
    stopped: BigInt(info.totalTokens) * 100n >= BigInt(info.limit) * BigInt(CONTEXT_STOP_PERCENT) };
}
export function contextUsageObservation(info, ownedSessionId, now = Date.now(), previous = null) {
  let reading = null;
  try { reading = contextBudgetReading(info?.contextInfo); } catch { /* Unavailable occupancy is not zero. */ }
  const sessionId = typeof info?.sessionId === "string" && runtimeSession.test(info.sessionId) ? info.sessionId : null;
  const observedAt = Number.isSafeInteger(info?.observedAt) && info.observedAt >= 0 ? info.observedAt : null;
  const validUntil = reading && sessionId && observedAt !== null &&
    Number.isSafeInteger(observedAt + CONTEXT_READING_MAX_AGE_MS) ? observedAt + CONTEXT_READING_MAX_AGE_MS : null;
  const fresh = info?.timestampValid !== false && sessionId === ownedSessionId && validUntil !== null &&
    Number.isSafeInteger(now) && now >= 0 && observedAt <= now + CONTEXT_TIMESTAMP_SKEW_MS && now <= validUntil;
  const quality = fresh && info?.status?.error == null ? "observed" : "unknown";
  const stopped = info?.cutoff === true || info?.status?.stopped === true;
  const latched = typeof ownedSessionId === "string" && runtimeSession.test(ownedSessionId) &&
    (previous?.latchedRuntimeSessionId === ownedSessionId || quality === "observed" && stopped);
  return { quality, stopped: latched || stopped,
    ...(latched ? { latchedRuntimeSessionId: ownedSessionId } : {}),
    source: info?.source ?? null, runtimeSessionId: sessionId,
    usedTokens: reading?.currentTokens ?? null, capacityTokens: reading?.tokenLimit ?? null, observedAt, validUntil };
}

export function openContextBudgetStore({ directory, identity: supplied }) {
  const bound = identity(supplied), binding = generationBinding(bound);
  const root = resolve(directory), hash = value => createHash("sha256").update(value).digest("hex"), key = hash(binding);
  const path = join(root, `${key}.json`), reconciliationPath = join(root, `${key}.reconciliation.json`);
  function physical() {
    mkdirSync(root, { recursive: true, mode: 0o700 });
    const stat = lstatSync(root);
    if (!stat.isDirectory() || stat.isSymbolicLink() || realpathSync(root) !== root)
      throw new Error("Context stop records require exact physical host storage.");
  }
  function jsonAt(candidate) {
    const stat = lstatSync(candidate, { throwIfNoEntry: false });
    if (!stat) return null;
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 2048)
      throw new Error("Context stop record is linked, oversized or not ordinary storage.");
    const record = JSON.parse(readFileSync(candidate, "utf8"));
    if (record === null || typeof record !== "object" || Array.isArray(record))
      throw new Error("Context stop record is malformed.");
    return record;
  }
  function recordAt(candidate) {
    const record = jsonAt(candidate);
    if (record === null) return null;
    if (Object.keys(record).sort().join(",") !== "identity,reading,recordedAt,stopped" ||
        ![hash(generationBinding(record.identity)), hash(JSON.stringify(identity(record.identity)))]
          .some(digest => candidate === join(root, `${digest}.json`)) || record.stopped !== true ||
        !Number.isSafeInteger(record.recordedAt) || record.recordedAt < 0 || !contextBudgetReading(record.reading).stopped)
      throw new Error("Context stop record does not bind this session's observed cutoff.");
    return structuredClone(record);
  }
  function read() {
    physical();
    const record = recordAt(path);
    if (record) {
      if (generationBinding(record.identity) !== binding) throw new Error("Context stop record does not bind this generation.");
      return record;
    }
    // Older journals used the complete runtime identity; do not lose their generation's stop.
    const names = readdirSync(root);
    if (names.length > 10000) throw new Error("Context stop journal scan exceeds its bound.");
    for (const name of names) {
      if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
      const legacy = recordAt(join(root, name));
      if (legacy && generationBinding(legacy.identity) === binding) return legacy;
    }
    return null;
  }
  function readReconciliation() {
    physical();
    const record = jsonAt(reconciliationPath);
    if (record === null) return null;
    if (Object.keys(record).sort().join(",") !== "identity,needsReconciliation,recordedAt" ||
        generationBinding(record.identity) !== binding || record.needsReconciliation !== true ||
        !Number.isSafeInteger(record.recordedAt) || record.recordedAt < 0)
      throw new Error("Context reconciliation fence does not bind this generation.");
    return record;
  }
  return {
    read,
    readReconciliation,
    requireReconciliation(recordedAt, sourceIdentity = bound) {
      physical();
      const source = identity(sourceIdentity);
      if (generationBinding(source) !== binding || !Number.isSafeInteger(recordedAt) || recordedAt < 0)
        throw new Error("A context reconciliation fence needs its exact generation and failure time.");
      const record = { identity: source, recordedAt, needsReconciliation: true };
      try { writeFileSync(reconciliationPath, `${JSON.stringify(record)}\n`, { flag: "wx", mode: 0o600, flush: true }); }
      catch (error) {
        if (error.code !== "EEXIST") throw error;
        readReconciliation();
        writeFileSync(reconciliationPath, readFileSync(reconciliationPath), { flag: "r+", flush: true });
      }
    },
    stop(reading, recordedAt, sourceIdentity = bound) {
      physical();
      const source = identity(sourceIdentity);
      if (generationBinding(source) !== binding || !contextBudgetReading(reading).stopped ||
          !Number.isSafeInteger(recordedAt) || recordedAt < 0)
        throw new Error("A context stop must preserve its actual cutoff reading and time.");
      const existing = read();
      if (existing) {
        const existingPath = recordAt(path) ? path : join(root, `${hash(JSON.stringify(identity(existing.identity)))}.json`);
        recordAt(existingPath);
        writeFileSync(existingPath, readFileSync(existingPath), { flag: "r+", flush: true });
        return existing;
      }
      const record = { identity: source, reading: { totalTokens: reading.totalTokens, limit: reading.limit }, recordedAt, stopped: true };
      try { writeFileSync(path, `${JSON.stringify(record)}\n`, { flag: "wx", mode: 0o600, flush: true }); }
      catch (error) {
        if (error.code !== "EEXIST") throw error;
        // Any valid stop for this project/agent/generation is sufficient. Keep its original
        // reading and runtime provenance even when another runtime retries a different cutoff.
        recordAt(path);
        writeFileSync(path, readFileSync(path), { flag: "r+", flush: true });
      }
      return read();
    },
  };
}

    // One owner/generation capability gate. Projections and asynchronous telemetry results never grant permission.
    export function createCoordinatorPressureGate({ directory, identity: supplied, clock = Date.now, onCheckpointRequested = () => {} }) {
      if(!supplied||Object.keys(supplied).sort().join(",")!=="agentId,generation,ownerId,projectId"||
        !uuid.test(supplied.ownerId))throw new Error("Coordinator pressure requires an exact runtime owner.");
      identity({projectId:supplied.projectId,agentId:supplied.agentId,generation:supplied.generation,sessionId:supplied.ownerId});
      const bound=Object.freeze({projectId:supplied.projectId,agentId:supplied.agentId,ownerId:supplied.ownerId,generation:supplied.generation}),root=resolve(directory);
      const key=createHash("sha256").update(JSON.stringify(bound)).digest("hex");
      const generationKey=createHash("sha256").update(generationBinding({projectId:bound.projectId,agentId:bound.agentId,
        generation:bound.generation,sessionId:bound.ownerId})).digest("hex");
      const sharedKinds=new Set(["obligation","needs","handoff","restart"]);
      const journalKey=kind=>sharedKinds.has(kind)?generationKey:key;
      let state="unknown",runtimeSessionId=null,last=null,obligation=null,hardStop=null,notified=false,capabilityIssued=false,restartRequest=null,operatorStopped=false,needsDecisionId=null;
      let agedOut=false;
      const capabilities=new WeakMap();
      let fenceHandler=null;
      function physical(){
        mkdirSync(root,{recursive:true,mode:0o700});
        const stat=lstatSync(root);
        if(!stat.isDirectory()||stat.isSymbolicLink()||realpathSync(root)!==root)throw new Error("Coordinator pressure storage is not physical.");
      }
      function read(kind){
        physical();
        let path=join(root,`${journalKey(kind)}.coordinator-${kind}.json`),stat=lstatSync(path,{throwIfNoEntry:false});
        if(!stat&&sharedKinds.has(kind)){
          path=join(root,`${key}.coordinator-${kind}.json`);stat=lstatSync(path,{throwIfNoEntry:false});
        }
        if(!stat)return null;
        if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>8192)throw new Error("Coordinator pressure journal is unsafe.");
        const value=JSON.parse(readFileSync(path,"utf8"));
        if(value.version!==1||!value.identity||!uuid.test(value.identity.ownerId)||
          (sharedKinds.has(kind)?value.identity.projectId!==bound.projectId||value.identity.agentId!==bound.agentId||
            value.identity.generation!==bound.generation:JSON.stringify(value.identity)!==JSON.stringify(bound))||value.kind!==kind||
          !Number.isSafeInteger(value.at)||value.at<0)throw new Error("Coordinator pressure journal lost its owner.");
        if(!value.payload||typeof value.payload!=="object"||Array.isArray(value.payload))
          throw new Error("Coordinator pressure journal payload is invalid.");
        if(kind==="obligation"&&(!uuid.test(value.payload.id)||
          contextBudgetReading(value.payload.sample?.contextInfo).percent<60)||
          kind==="hard-stop"&&!contextBudgetReading(value.payload.contextInfo).stopped||
          kind==="operator-stop"&&(value.payload.confirmed!==true||!uuid.test(value.payload.settlementId))||
          kind==="capability"&&value.payload.issued!==true||
          kind==="needs"&&!uuid.test(value.payload.decisionId)||
          kind==="restart"&&(value.payload.state!=="requested"||!/^[a-f0-9]{64}$/.test(value.payload.digest))||
          kind==="handoff"&&!/^[a-f0-9]{64}$/.test(value.payload.digest))
          throw new Error("Coordinator pressure journal evidence is invalid.");
        return value;
      }
      function write(kind,payload){
        const prior=read(kind);
        if(prior)return prior;
        const value={version:1,identity:bound,kind,at:clock(),payload},bytes=`${JSON.stringify(value)}\n`;
        if(Buffer.byteLength(bytes)>8192)throw new Error("Coordinator pressure journal exceeds its bound.");
        writeFileSync(join(root,`${journalKey(kind)}.coordinator-${kind}.json`),bytes,{flag:"wx",mode:0o600,flush:true});
        return read(kind);
      }
      function failure(message){
        state="reconciliation-required";
        try{write("reconciliation",{message:String(message).slice(0,1000)});}catch{/* The synchronous fence remains closed. */}
      }
      function persist(){
        try{
          if(obligation&&runtimeSessionId){
            obligation.sample.sessionId??=runtimeSessionId;
            write("obligation",obligation);
          }
          if(hardStop&&runtimeSessionId){
            hardStop.sessionId??=runtimeSessionId;
            write("hard-stop",hardStop);
            openContextBudgetStore({directory:root,identity:{projectId:bound.projectId,agentId:bound.agentId,
              generation:bound.generation,sessionId:runtimeSessionId}}).stop(hardStop.contextInfo,clock());
          }
          if(obligation&&runtimeSessionId&&!notified){
            notified=true;onCheckpointRequested(structuredClone(obligation));
          }
        }catch(error){failure(error.message);throw error;}
      }
      try{
        obligation=read("obligation")?.payload??null;
        hardStop=read("hard-stop")?.payload??null;
        const restart=read("restart");
        restartRequest=restart?{...restart.payload,at:restart.at}:null;operatorStopped=!!read("operator-stop");
        needsDecisionId=read("needs")?.payload?.decisionId??null;
        capabilityIssued=!!read("capability");
        state=read("reconciliation")?"reconciliation-required":operatorStopped?"retired":hardStop?"hard-stopped":obligation?"checkpoint-only":"unknown";
      }catch(error){failure(error.message);}
      const api={
        identity:bound,
        get state(){return state;},
        snapshot(){return {state,runtimeSessionId,reading:last&&structuredClone(last),obligation:obligation&&structuredClone(obligation),
          restartRequest:restartRequest&&structuredClone(restartRequest),operatorStopped,needsDecisionId};},
        bindSession(sessionId){
          if(!runtimeSession.test(sessionId)||runtimeSessionId&&runtimeSessionId!==sessionId)throw new Error("Coordinator SDK session binding changed.");
          runtimeSessionId=sessionId;
          if(last)last.sessionId??=sessionId;
          const budget=openContextBudgetStore({directory:root,identity:{projectId:bound.projectId,agentId:bound.agentId,
            generation:bound.generation,sessionId}});
          const prior=budget.read();
          if(prior&&!hardStop){
            hardStop={sessionId:prior.identity.sessionId,contextInfo:prior.reading,observedAt:prior.recordedAt,source:"durable-budget-journal"};
            obligation??={id:randomUUID(),sample:structuredClone(hardStop)};
            state="hard-stopped";
          }
          if(budget.readReconciliation())failure("The budget generation requires reconciliation.");
          persist();
        },
        observe(sample){
          if(["retired","reconciliation-required"].includes(state))return false;
          if(runtimeSessionId&&sample?.sessionId!==runtimeSessionId||sample?.generation!==undefined&&sample.generation!==bound.generation)return false;
          agedOut=false;
          if(state==="healthy")state="unknown";
          let reading=null;
          try{reading=contextBudgetReading(sample?.contextInfo);}catch{/* Unknown is never healthy. */}
          const now=clock(),fresh=reading&&runtimeSessionId&&sample.sessionId===runtimeSessionId&&
            sample.timestampValid!==false&&sample.status?.error==null&&Number.isSafeInteger(now)&&now>=0&&
            Number.isSafeInteger(sample.observedAt)&&sample.observedAt>=0&&
            sample.observedAt<=now+CONTEXT_TIMESTAMP_SKEW_MS&&
            now-sample.observedAt<=CONTEXT_READING_MAX_AGE_MS;
          last=sample&&structuredClone(sample);
          if(fresh&&BigInt(reading.currentTokens)*100n>=BigInt(reading.tokenLimit)*60n&&!obligation)
            obligation={id:randomUUID(),sample:structuredClone(sample)};
          if(fresh&&reading.stopped&&!hardStop)hardStop=structuredClone(sample);
          // Close synchronously before journal I/O, callbacks, or any promise can run.
          state=hardStop?"hard-stopped":obligation?"checkpoint-only":fresh?"healthy":"unknown";
          if(state==="hard-stopped"&&fenceHandler){
            try{fenceHandler();}catch(error){failure(String(error.message));}
          }
          persist();
          return true;
        },
        reconcileStatus(status){
          if(status?.errorKind==="storage")failure(status.error??"Context storage failed.");
          else if(status?.errorKind==="telemetry")api.markUnknown();
          else if(status?.stopped&&!hardStop){
            const record=runtimeSessionId&&openContextBudgetStore({directory:root,identity:{projectId:bound.projectId,agentId:bound.agentId,
              generation:bound.generation,sessionId:runtimeSessionId}}).read();
            if(record){
              hardStop={sessionId:record.identity.sessionId,contextInfo:record.reading,observedAt:record.recordedAt,source:"durable-budget-journal"};
              obligation??={id:randomUUID(),sample:structuredClone(hardStop)};
              state="hard-stopped";persist();
              if(fenceHandler)fenceHandler();
            }
            else failure("A stopped context generation lacks its cutoff evidence.");
          }
        },
        assertOrdinary(){
          const now=clock();
          if(state==="healthy"&&(!last||!Number.isSafeInteger(now)||
              now+CONTEXT_TIMESTAMP_SKEW_MS<last.observedAt||now-last.observedAt>CONTEXT_READING_MAX_AGE_MS)){
            agedOut=!!last&&Number.isSafeInteger(now)&&now>=last.observedAt-CONTEXT_TIMESTAMP_SKEW_MS&&
              now-last.observedAt>CONTEXT_READING_MAX_AGE_MS;
            state="unknown";
          }
          if(state!=="healthy"||!runtimeSessionId)throw Object.assign(new Error(`Coordinator pressure gate is ${state}; coordinator parked or checkpointing; ordinary work is fenced.`),
            {code:"coordinator_context_pressure"});
        },
        assertAdmission(){
          try{api.assertOrdinary();}
          catch(error){
            // Queuing owed mail adds no model context. The effect boundary still needs a fresh sample.
            const now=clock();
            if(state!=="unknown"||!agedOut||!runtimeSessionId||obligation||hardStop||operatorStopped||needsDecisionId||restartRequest||
              !Number.isSafeInteger(now)||!last||now+CONTEXT_TIMESTAMP_SKEW_MS<last.observedAt||
              now-last.observedAt<=CONTEXT_READING_MAX_AGE_MS)throw error;
          }
        },
        checkpointCapability(){
          if(!["checkpoint-only","hard-stopped"].includes(state)||capabilityIssued||read("needs")||read("capability"))
            throw new Error("A checkpoint needs one pending owner-bound pressure obligation.");
          const issued=write("capability",{issued:true});
          if(issued.payload.issued!==true)throw new Error("Checkpoint capability could not be durably consumed.");
          capabilityIssued=true;
          const capability=Object.freeze({ownerId:bound.ownerId,generation:bound.generation});
          capabilities.set(capability,{prompt:COORDINATOR_CHECKPOINT_PROMPT,used:false,active:false});
          return capability;
        },
        assertCheckpoint(capability,name="context_checkpoint"){
          const record=capabilities.get(capability);
          if(!record||!record.active||!["checkpoint-only","hard-stopped"].includes(state)||name!=="context_checkpoint")
            throw Object.assign(new Error("Only the owner-bound checkpoint capability is allowed."),{code:"coordinator_checkpoint_capability"});
        },
        consumeCheckpoint(capability,prompt){
          const record=capabilities.get(capability);
          if(!record||record.used||record.prompt!==prompt||!["checkpoint-only","hard-stopped"].includes(state))
            throw Object.assign(new Error("Checkpoint capability is expired, reused, or for another prompt."),{code:"coordinator_checkpoint_capability"});
          record.used=true;record.active=true;
        },
        endCheckpoint(capability){const record=capabilities.get(capability);if(record)record.active=false;},
        needsYou(decisionId){
          if(!uuid.test(decisionId))throw new Error("Needs-you requires its durable decision identity.");
          needsDecisionId=write("needs",{decisionId}).payload.decisionId;
          return needsDecisionId;
        },
        handoffVerified(digest,verify){
          if(operatorStopped||state==="retired")
            throw new Error("An operator Stop retired this pressure obligation; restart cannot be requested.");
          const saved=verify();
          if(!obligation||!/^[a-f0-9]{64}$/.test(digest)||saved?.digest!==digest||
            saved.source?.projectId!==bound.projectId||saved.source?.agentId!==bound.agentId||
            saved.source?.sessionId!==bound.ownerId||saved.source?.generation!==bound.generation)
            throw new Error("Verify this exact owned durable handoff before requesting restart.");
          const prior=write("handoff",{digest});
          if(prior.payload.digest!==digest)throw new Error("A different handoff already resolved this obligation.");
          const request=write("restart",{id:randomUUID(),state:"requested",digest,source:{...bound,sessionId:runtimeSessionId}});
          if(request.payload.digest!==digest)throw new Error("Restart request digest changed.");
          restartRequest={...request.payload,at:request.at};return structuredClone(restartRequest);
        },
        requireReconciliation:failure,
        markUnknown(){agedOut=false;if(state==="healthy")state="unknown";},
        setFenceHandler(handler){
          if(fenceHandler&&fenceHandler!==handler)throw new Error("This runtime owner already has its pressure supervisor.");
          fenceHandler=handler;
        },
        retire(){state="retired";},
        operatorStopConfirmed(receipt){
          if(!receipt||receipt.kind!=="agent_process_settlement"||receipt.agentId!==bound.agentId||
            receipt.projectId!==bound.projectId||receipt.ownerId!==bound.ownerId||
            receipt.generation!==bound.generation||receipt.processStatus!=="stopped")
            throw new Error("Operator Stop needs its confirmed owned-process receipt.");
          write("operator-stop",{confirmed:true,settlementId:receipt.id});
          operatorStopped=true;state="retired";
        },
      };
      return api;
    }
// This gate never grants file/tool permissions; callers must still enforce their existing policy.
export function createContextBudget({ identity: supplied, readContext, store, timeoutMs = 1500,
  maxAgeMs = CONTEXT_READING_MAX_AGE_MS, clock = Date.now, freshCutoffOnly = false }) {
  const bound = identity(supplied), binding = generationBinding(bound);
  if (typeof readContext !== "function" || typeof store?.read !== "function" || typeof store?.stop !== "function" ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 1)
    throw new Error("Context monitoring needs a host telemetry reader, durable store and bounded timing.");
  let stopped = unpersistedStops.has(binding) || unreconciledGenerations.has(binding), pending = null, queue = Promise.resolve();
  function rememberReconciliation(record = null) {
    stopped = true;
    if (!unreconciledGenerations.has(binding)) {
      const now = clock();
      unreconciledGenerations.set(binding, record ?? { identity: bound,
        recordedAt: Number.isSafeInteger(now) && now >= 0 ? now : Date.now(), needsReconciliation: true });
    }
  }
  function persistReconciliation() {
    const record = unreconciledGenerations.get(binding);
    if (record) store.requireReconciliation?.(record.recordedAt, record.identity);
  }
  function persisted() {
    try {
      const reconciliation = store.readReconciliation?.();
      if (reconciliation) {
        if (generationBinding(reconciliation.identity) !== binding || reconciliation.needsReconciliation !== true)
          throw new Error("Context reconciliation fence belongs to another generation.");
        rememberReconciliation(reconciliation);
      }
      const record = store.read();
      if (record) {
        if (generationBinding(record.identity) !== binding || record.stopped !== true ||
            !contextBudgetReading(record.reading).stopped)
          throw new Error("Context stop store belongs to another generation.");
        stopped = true;
      }
      return record;
    } catch (error) {
      rememberReconciliation();
      throw error;
    }
  }
  function persistStop() {
    const cutoff = unpersistedStops.get(binding);
    if (!cutoff) return;
    stopped = true;
    store.stop(cutoff.reading, cutoff.recordedAt, cutoff.identity);
    if (!persisted()) throw new Error("The context cutoff has not been durably recorded.");
    if (unpersistedStops.get(binding) === cutoff) unpersistedStops.delete(binding);
  }
  async function refresh(sample, supplied = false, isCurrent = () => true) {
    if (!isCurrent()) return null;
    let timer, reading = null, error = null, errorKind = null;
    try {
      let result = sample;
      if (!supplied) {
        if (pending) throw new Error("The previous context telemetry request has not settled.");
        const controller = new AbortController();
        const request = Promise.resolve().then(() => readContext({ signal: controller.signal }));
        pending = request;
        request.then(() => { if (pending === request) pending = null; },
          () => { if (pending === request) pending = null; });
        result = await Promise.race([request, new Promise((_, reject) => {
          timer = setTimeout(() => { controller.abort(); reject(new Error("Context telemetry timed out.")); }, timeoutMs);
        })]);
      }
      const now = clock();
      if (result?.sessionId !== bound.sessionId || !Number.isSafeInteger(now) || now < 0)
        throw new Error("Context telemetry is stale, missing or bound to another session.");
      reading = contextBudgetReading(result.contextInfo);
      const fresh=result.timestampValid !== false && Number.isSafeInteger(result.observedAt) && result.observedAt >= 0 &&
        result.observedAt <= now + CONTEXT_TIMESTAMP_SKEW_MS &&
        now - result.observedAt <= maxAgeMs && result.status?.error == null;
      if (reading.stopped && (!freshCutoffOnly || fresh)) {
        stopped = true;
        if (!unpersistedStops.has(binding))
          unpersistedStops.set(binding, { identity: bound, reading: structuredClone(result.contextInfo), recordedAt: now });
      }
      if(!fresh)throw new Error("Context telemetry is stale, missing or bound to another session.");
    } catch (failure) {
      reading = null;
      error = failure instanceof Error ? failure.message : "Context monitoring failed.";
      errorKind = "telemetry";
    } finally { clearTimeout(timer); }
    try { persisted(); persistStop(); persistReconciliation(); }
    catch (failure) {
      stopped = true;
      reading = null;
      error = failure instanceof Error ? failure.message : "Context stop storage failed.";
      errorKind = "storage";
      try { persistReconciliation(); } catch { /* The in-memory fence remains pending while storage is unavailable. */ }
    }
    if (unreconciledGenerations.has(binding)) {
      stopped = true;
      error ??= "Context storage requires reconciliation. Continue only in a fresh generation.";
      errorKind = "storage";
    }
    return { stopped, reading, error, errorKind };
  }
  function enqueue(sample, supplied = false, isCurrent) {
    const result = queue.then(() => refresh(sample, supplied, isCurrent));
    queue = result.then(() => undefined, () => undefined);
    return result;
  }
  function ordinaryStatus(status) {
    if (status === null) return null;
    return { ...status, allowed: !status.stopped && status.error === null,
      reason: unreconciledGenerations.has(binding) ? "Context storage requires reconciliation. Save the handoff and use a fresh generation." :
        status.stopped ? "Context cutoff is latched. Save the handoff and continue in a fresh session." :
        status.error ? `Context is unknown: ${status.error}` : null };
  }
  return {
    requireReconciliation() {
      rememberReconciliation();
      persistReconciliation();
    },
    check: () => enqueue(),
    ingest(sample, { isCurrent = () => true } = {}) {
      const observed = structuredClone(sample);
      return enqueue(observed, true, isCurrent).then(ordinaryStatus);
    },
    async beforeOrdinaryWork() {
      return ordinaryStatus(await enqueue());
    },
  };
}
