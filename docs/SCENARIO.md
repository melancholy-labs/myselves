# myselves demo scenario contract

Existing index reuse, not new live import. No real mail/message sends in this demo. No private source data in Git.

## API
- GET /api/sources → {sources:[{id,label,available,description}],demo:true}. IDs slack,notion,daylines,workflowy,gmail,calendar,kakao. Available reflects existing data. Gmail/calendar may unavailable; display demo choice without claiming imported.
- POST /api/connect {sources:[ids]} → {connected:[ids],unavailable:[ids],demo:true,message}. Progress UI stages are local preparation/connecting existing index, not actual sync percentages. At least1 available source required. Connect choice is presentation-only and does not change global index. Clearly label existing index demo; do not claim per-source enforced retrieval.
- GET /api/recap?section=overview|family|people|events|life → getRecap result. {section,title,summary,items,chart?,sourceLabel,provenance,stats}. Items {id,title,summary,date,dateLabel,categories,evidence:[{source,title,date?,quote,url?}],name?,context?,recordCount?}. People contact:null; no guessed contact. Life chart {min:-5,max:5,zero:0,interpretation,points:[{id,date,dateLabel,title,score,reason}]}; scores subjective prior reflection not measured psychological health.
- POST /api/chat unchanged; optional recapSection accepted and added as curated evidence by server. Cards shown on selecting topic + question sent via actual AutoRAG Agent. User can click overview/family/people/events/life while data card remains. Voice speaks answer. Recap snapshot is existing curated data, label so.
- POST /api/thanks {personId,instruction?} → {recipient:{id,name,contact:null},draft,delivery:'draft-only',model}. Server selects known person from recap and drafts using Qwen evidence. UI editable draft + copy; no sent status or actual send. Keep email/Kakao choice as draft format only.
- POST /api/transcribe raw Blob, Content-Type audio/webm|audio/ogg|audio/wav|audio/mpeg → {text,provider,model,realtime:false}; max6MiB. UI record/stop, then transcript fills composer for user review/send. Native shell microphone permission configured separately.
- Avatar video endpoint pending provider contract; frontend leave hook. Static portrait+Qwen audio current fallback; do not play unrelated old clip over new answer. Only explicit generate-video action makes paid video, per turn.

## Journey
1 Source chooser (existing data demo), local connection progress.
2 Avatar left, chat right, default year review. First prompt '올 한 해도 끝나가. 올해 내가 어땠는지 쭉 돌아보고 정리해줄래?'
3 Overview then family/people/events/life cards, click→contextual conversation. Existing sixcategories remain in data.
4 Gratitude: choose known person, draft message, edit/copy (no actual send).
5 Next-year goals from review, accept/edit saved choices.
6 What I truly want: past records across years, year=null, evidence-based discussion not diagnosis.

UI owner public/; audio owner server/voice.mjs server/avatar-video.mjs only; root server/index.mjs and qwen.mjs; recap owner server/recap.mjs. No cross edits.
