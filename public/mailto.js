/** Prepare a mail-app handoff; this never sends email or looks up addresses. */
export function buildMailto({to='',subject='',body=''}={}){
 if(typeof to!=='string'||typeof subject!=='string'||typeof body!=='string')throw new Error('메일 내용을 확인해주세요.');
 const recipient=to.trim();
 if(/[\r\n\u0000-\u001f\u007f]/.test(to)||/[\r\n\u0000-\u001f\u007f]/.test(subject))throw new Error('받는 사람과 제목에는 줄바꿈을 넣을 수 없어요.');
 if(recipient&&!/^[A-Za-z0-9.!#$%&'*+/=^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/.test(recipient))throw new Error('이메일 주소 하나를 입력해주세요. 주소를 모르면 비워둘 수 있어요.');
 if(subject.length>200||body.length>20000)throw new Error('메일 제목이나 본문이 너무 길어요. 내용을 줄여주세요.');
 return `mailto:${recipient?encodeURIComponent(recipient):''}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
