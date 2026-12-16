// Engine 6B advisory-only canonical context. This module cannot grant, reduce or veto PAPER permission.
import {readAuthorizedWorkingStructure} from "../../engine27/v2/readAuthorizedWorkingStructure.js";
const object=x=>x&&typeof x==="object"&&!Array.isArray(x)?x:null;
const pick=(...xs)=>xs.find(x=>x!==undefined&&x!==null)??null;
function published(degree){
  if(!object(degree)) return {available:false};
  return {available:degree.available===true,activeWave:degree.activeWave??null,
    workingDirection:degree.direction??null,stage:degree.stage??null,
    selectionStatus:degree.selectionStatus??null,modelVersion:degree.modelVersion??null,
    sourcePath:degree.sourcePath??null,levels:Array.isArray(degree.levels)?structuredClone(degree.levels):[],
    completionConfirmed:degree.completionConfirmed===true};
}
export function buildEngine6AdvisoryContext({snapshot=null,engine25Participation=null,engine29Stress=null}={}){
  const wave=readAuthorizedWorkingStructure(snapshot);
  const strategy=snapshot?.strategies?.["intraday_scalp@10m"];
  const engine25=object(engine25Participation);
  const market25=object(strategy?.engine25Context);
  const e29=object(engine29Stress);
  const participation=object(engine25?.participation);
  const pressure=object(participation?.distributionPressure);
  const tactical=object(e29?.marketCharacter);
  const result={
    schema:"engine6.marketIntelligenceAdvisory.v1",mode:"READ_ONLY_ADVISORY",
    noPermissionCreated:true,noEntryVeto:true,noSizingAuthority:true,noExecution:true,
    wave:{
      available:wave.available===true,reasonCode:wave.reasonCode??null,
      ownerRevision:wave.publication?.publicationRevision??null,
      ownerApprovalReference:wave.publication?.selectionApprovalReference??null,
      publishedAt:wave.publication?.publishedAt??null,
      selectionStatus:wave.publication?.status??"UNAVAILABLE",
      // Clearly separated from the authorized selection: an owner wave hypothesis
      // is never a live trend measurement or Engine6 LONG permission.
      ownerResearch:(()=>{
        const research=strategy?.engine22WaveStrategy?.currentWavelength?.ownerResearchContext;
        if (research?.schema!=="engine22.ownerNov23ResearchContext.v1" ||
            research?.noExecution!==true || research?.noPermissionCreated!==true)
          return {available:false,reasonCode:"OWNER_RESEARCH_NOT_AVAILABLE"};
        return {
          available:true,source:"ENGINE22_OWNER_RESEARCH_ONLY",
          observedOn:research.observedOn??null,
          asOfUtc:research.asOfUtc??null,
          pointInTimeAsOfAvailable:research.pointInTimeAsOfAvailable===true,
          higherDegreeDirection:research.primary?.direction??null,
          higherDegreeWave:research.primary?.activeWave??null,
          higherDegreeStage:research.primary?.stage??null,
          intermediateWorkingDirection:research.intermediate?.direction??null,
          minorWorkingDirection:research.minor?.direction??null,
          microWorkingDirection:research.micro?.direction??null,
          microStage:research.micro?.stage??null,
          intradayState:research.submicro?.stage??"UNRESOLVED",
          screenshotOnly:true,notLive:true,noEntryPermission:true,
          noVeto:true,noExecution:true
        };
      })(),
      ownerWaveRoadmap:(()=>{
        const m=strategy?.engine22WaveStrategy?.currentWavelength?.ownerWaveRoadmap;
        if(m?.schema!=="engine22.ownerWaveRoadmap.v1" ||
           m.noPermissionCreated!==true || m.noExecution!==true)
          return {available:false,reasonCode:"OWNER_WAVE_ROADMAP_UNAVAILABLE"};
        return {available:true,source:"ENGINE22_OWNER_RESEARCH_ONLY",
          effectiveAtUtc:m.effectiveAtUtc,pointInTimeSourceVerified:false,
          primary:{activeWave:m.primary?.activeWave??null,direction:m.primary?.direction??null,
            stage:m.primary?.stage??null},
          intermediate:{activeWave:m.intermediate?.activeWave??null,
            direction:m.intermediate?.direction??null,stage:m.intermediate?.stage??null},
          micro:{activeWave:m.micro?.activeWave??null,direction:m.micro?.direction??null,
            stage:m.micro?.stage??null,completionConfirmed:m.micro?.completionConfirmed===true},
          submicro:{direction:m.submicro?.direction??null,stage:m.submicro?.stage??null},
          noEntryPermission:true,noVeto:true,noExecution:true,notLive:true};
      })(),
      // A11 (issue #479): owner Micro/Submicro count transition state. PROPOSED_PENDING_OWNER
      // is UNCONFIRMED: shown for context only; it never changes Engine 6 permission.
      ownerLowerDegreeTransition:(()=>{
        const cw=strategy?.engine22WaveStrategy?.currentWavelength;
        const m=cw?.ownerNov29LowerDegree, t=cw?.ownerTransitions;
        if(m?.schema!=="engine22.ownerNov29LowerDegreeResearch.v1"||m.noExecution!==true||m.noPermissionCreated!==true)
          return {available:false,reasonCode:"OWNER_LOWER_DEGREE_UNAVAILABLE"};
        const states=["CURRENT","PROPOSED_PENDING_OWNER","CONFIRMED"];
        const one=d=>{
          const c=m[d]||{};
          const transitionState=states.includes(c.transitionState)?c.transitionState:"CURRENT";
          const proposed=transitionState==="PROPOSED_PENDING_OWNER";
          // A count the owner confirmed invalid is not a W3 (or any wave) until the recount.
          const invalid=c.ownerCountStatus==="INVALIDATED_CONFIRMED";
          return {activeWave:invalid?null:c.activeWave??null,direction:invalid?null:c.direction??null,
            publishedAtUtc:c.publishedAtUtc??c.publishFromUtc??null, // Engine 22 card age (owner 12/16 11:31 AZ); context only
            stage:invalid?"COUNT_INVALID_RECOUNT_PENDING":c.stage??null,
            transitionState,transitionId:c.transitionId??null,
            // true only for an owner-confirmed transition; false while proposed; null when no rule applies.
            ownerConfirmed:transitionState==="CONFIRMED"?true:proposed?false:null,
            unconfirmed:proposed,ownerCountStatus:c.ownerCountStatus??null,
            // A14: W4 DOWN developing (owner W3 high): context only, never permission.
            ...(c.stage==="W4_DOWN_DEVELOPING"?{w3High:c.w3High?.price??null,hardFloor:c.hardFloor?.price??null,watchLabel:c.watchLabel??null}:{}),
            // A16: owner-chosen W4 pattern (e.g. EXPANDED_FLAT, C down): context only, never permission.
            ...(c.w4BHigh?{w4Pattern:c.w4Pattern??null,w4ActiveSubwave:c.w4ActiveSubwave??null,w4BHigh:c.w4BHigh.price??null}:{}),
            ...(proposed&&c.proposedAlternate?.w3High?{proposedW3High:c.proposedAlternate.w3High.price??null}:{}),recountPending:c.confirmedAlternate?.recountPending===true,watching:c.watching===true,watchStatus:c.watchStatus??"NO_KILL_RULE_REGISTERED",proposedAlternate:proposed&&c.proposedAlternate?{
              label:c.proposedAlternate.label??null,alternateLabel:c.proposedAlternate.alternateLabel??null,
              w2Low:c.proposedAlternate.w2Low?.price??null,stage:c.proposedAlternate.stage??null,
              invalidation:c.proposedAlternate.invalidation?{rule:c.proposedAlternate.invalidation.rule??null,
                observedAtUtc:c.proposedAlternate.invalidation.observedAtUtc??null,
                closePrice:c.proposedAlternate.invalidation.closePrice??null}:null}:null};
        };
        return {available:true,source:"ENGINE22_OWNER_RESEARCH_ONLY",
          micro:one("micro"),submicro:one("submicro"),
          transitionsEvaluatedAt:t?.evaluatedAt??null,
          proposedTreatedAsUnconfirmed:true,noEntryPermission:true,noVeto:true,noExecution:true,notLive:true};
      })(),
      submicro:published(wave.publication?.degrees?.submicro),
      micro:published(wave.publication?.degrees?.micro)
    },
    marketHealth:{
      available:Boolean(engine25||market25),timestamp:pick(engine25?.timestamp,engine25?.generatedAt,market25?.timestamp,market25?.generatedAt),
      intradayFreshness:engine25?.freshness?.intraday?.state??null,
      distributionPressure:{
        state:pressure?.state??null,
        oneHour:pressure?.oneHourTrend?.state??null,
        thirtyMinute:pressure?.thirtyMinuteConfirmation?.state??null,
        tenMinute:pressure?.tenMinuteAcceleration?.state??null,
        observations:Array.isArray(pressure?.observations)?structuredClone(pressure.observations):[]
      },
      alignment:market25?.marketInternals?.alignment?.overall??null,
      regime:market25?.regime??null,
      source:"ENGINE25_CANONICAL"
    },
    intraday:{
      available:Boolean(e29),timestamp:e29?.timestamp??null,
      dataDegraded:e29?.dataDegraded===true,
      tacticalState:e29?.tacticalState??null,
      fastTacticalState:e29?.fastTacticalState??null,
      parentMove:object(tactical?.move?.parent)?structuredClone(tactical.move.parent):null,
      liveConditionDiagnosticOnly:object(tactical?.move?.liveCondition)?structuredClone(tactical.move.liveCondition):null,
      liquidity:object(tactical?.liquidity)?structuredClone(tactical.liquidity):null,
      trap:object(tactical?.trap)?structuredClone(tactical.trap):null,
      squeeze:object(e29?.squeezeV2Observation)?structuredClone(e29.squeezeV2Observation):null,
      source:"ENGINE29_CANONICAL_NO_DOUBLE_COUNT"
    }
  };
  return result;
}
export default buildEngine6AdvisoryContext;
