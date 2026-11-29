// 입력 창 보호: 창에서 무언가 입력·선택하면 "바뀜"으로 표시해 두고, 저장하지 않은 채
// 바깥 클릭·Esc·✕로 닫으려 하면 먼저 물어봄. 저장 버튼이 코드로 닫는 것(dialog.close())은 그대로 닫힘
const CHANGE_BUTTONS = ".mods-pick button, [data-runs], [data-add], [data-del], [data-addrun], [data-delrun], [data-pick], [data-deckrow], [data-quick], .memo-clear, #slot-clear, #deck-clear";

const markDirty = (e) => {
    const d = e.target.closest?.("dialog[open]");
    if (d) d.dataset.dirty = "1";
};
document.addEventListener("input", markDirty, true);
document.addEventListener("change", markDirty, true);
document.addEventListener("click", (e) => { if (e.target.closest?.(CHANGE_BUTTONS)) markDirty(e); }, true);

// 창을 새로 열 때마다 "안 바뀜"으로 시작
const showModal = HTMLDialogElement.prototype.showModal;
HTMLDialogElement.prototype.showModal = function (...args) {
    delete this.dataset.dirty;
    return showModal.apply(this, args);
};

export function closeDialogSafely(d) {
    if (d.dataset.dirty && !confirm("저장하지 않은 내용이 있어요. 저장하지 않고 닫을까요?\n(취소를 누르면 창으로 돌아갑니다)")) return false;
    delete d.dataset.dirty;
    d.close();
    return true;
}

// Esc로 닫힐 때도 같은 확인
document.addEventListener("cancel", (e) => {
    const d = e.target;
    if (!(d instanceof HTMLDialogElement) || !d.dataset.dirty) return;
    e.preventDefault();
    closeDialogSafely(d);
}, true);
