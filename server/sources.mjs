import {existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const lab=resolve(process.env.AUTORAG_LAB_PATH||resolve(dirname(fileURLToPath(import.meta.url)),'../../playground/autorag'));
export function getSources(){return {demo:true,sources:[
 ['slack','Slack','data/messengers/slack-transcripts','이미 수집한 팀 대화'],
 ['notion','Notion','data/notion-monthly/search','기존 월간 회고'],
 ['daylines','Daylines','data/daylines/documents/daily','기존 일간 기록'],
 ['workflowy','WorkFlowy','data/historical/search/workflowy-daily','2015년부터의 일기'],
 ['gmail','Gmail',null,'이 데모에 연결된 메일 데이터가 없습니다'],
 ['calendar','Google Calendar',null,'이 데모에 연결된 일정 데이터가 없습니다'],
 ['kakao','KakaoTalk','data/messengers','기존 대화 자료']
 ].map(([id,label,p,description])=>({id,label,available:!!p&&existsSync(resolve(lab,p)),description}))};}
export function connectSources(ids){if(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'))throw new Error('자료를 선택해주세요.');const sources=getSources().sources;const connected=[...new Set(ids)].filter(id=>sources.some(s=>s.id===id&&s.available));if(!connected.length)throw new Error('기존 자료가 있는 소스를 하나 이상 선택해주세요.');return {connected,unavailable:ids.filter(id=>!connected.includes(id)),demo:true,message:'기존 인덱스를 연결했어요. 이번 데모는 새 수집이나 동기화를 수행하지 않으며, 대화 검색은 개인 일기와 회고 자료를 사용합니다.'};}
