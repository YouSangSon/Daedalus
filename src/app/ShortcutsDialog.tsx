import { Modal } from "./Modal";
import { KEYS } from "./shortcuts";

const LIST: [string, [string, string][]][] = [
  ["문서", [["새로 만들기", KEYS.new], ["문서 찾기", KEYS.find], ["지금 저장", KEYS.save], ["탭 닫기", KEYS.close]]],
  ["탭", [["다음 탭", KEYS.next], ["이전 탭", KEYS.previous], ["평면도", KEYS.plan], ["앞에서부터 순서대로", KEYS.tabs], ["마지막 탭", KEYS.last]]],
  ["왼쪽 목록에서", [["이름 바꾸기", KEYS.rename], ["휴지통으로 보내기", KEYS.trash]]],
  ["ERD 그림에서", [["테이블 찾기", KEYS.findTable], ["배치 되돌리기", KEYS.undo], ["배치 다시 하기", KEYS.redo], ["고른 것 옮기기", "방향키, Shift를 누르면 크게"]]],
  ["앱", [["왼쪽 목록 접기와 펼치기", KEYS.sidebar], ["화면 확대, 축소, 원래 크기", KEYS.zoom], ["종료", KEYS.quit]]],
];

export function ShortcutsDialog({ onClose }: { onClose(): void }) {
  return (
    <Modal className="shortcuts" labelledBy="shortcuts-title" onClose={onClose} onBackdrop={onClose}>
      <h2 id="shortcuts-title">단축키</h2>
      {LIST.map(([group, items]) => (
        <section key={group}>
          <h3>{group}</h3>
          <dl>
            {items.map(([name, keys]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>
                  <kbd>{keys}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <p>화이트보드의 단축키는 보드에서 ?를 누르면 나옵니다.</p>
      <div className="modal-actions">
        <button autoFocus onClick={onClose}>
          닫기
        </button>
      </div>
    </Modal>
  );
}
