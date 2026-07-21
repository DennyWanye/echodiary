import { Link } from 'react-router-dom';

/**
 * History — MINIMAL PLACEHOLDER.
 * TODO(T10): diary list (date desc + summary + 进行中 badge), empty-state
 * guidance, detail view with full conversation, and CardPreviewModal
 * (generate / regenerate / publish / copy link). Use api/client.listDiaries,
 * getDiary, generateCard, publishCard.
 */
export default function History() {
  return (
    <main className="page-placeholder">
      <h1>日记回顾</h1>
      <p>TODO：历史列表与匿名卡片将在后续任务（Task 10）实现。</p>
      <Link to="/">回到设备</Link>
    </main>
  );
}
