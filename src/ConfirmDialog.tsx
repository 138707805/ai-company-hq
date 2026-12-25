import Modal from './Modal'

/** confirm() 대신 쓰는 확인창 */
export default function ConfirmDialog({ text, onConfirm, onClose }: { text: string; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal labelledBy="confirm-text" onClose={onClose}>
      <p id="confirm-text">{text}</p>
      <div className="form-actions">
        <button type="button" onClick={onClose}>취소</button>
        <button
          type="button"
          className="primary"
          onClick={() => {
            onClose()
            onConfirm()
          }}
        >
          확인
        </button>
      </div>
    </Modal>
  )
}
