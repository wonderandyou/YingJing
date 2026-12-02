import { Button } from "@/components/Button";
import { Modal } from "@/components/Modal";
export function ConfirmDialog({ open, title, message, confirmText = "确定", cancelText = "取消", danger, onConfirm, onCancel }: {
  open: boolean; title: string; message: string; confirmText?: string; cancelText?: string; danger?: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onCancel} footer={
      <>
        <Button onClick={onCancel}>{cancelText}</Button>
        <Button variant={danger ? "danger" : "primary"} onClick={onConfirm}>{confirmText}</Button>
      </>
    }>
      <p className="text-[var(--fg-muted)] whitespace-pre-wrap">{message}</p>
    </Modal>
  );
}
