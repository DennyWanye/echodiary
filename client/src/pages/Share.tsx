import { Link, useParams } from 'react-router-dom';

/**
 * Share — MINIMAL PLACEHOLDER.
 * TODO(T11): fetch api/client.getSharedCard(shareId), render the anonymous
 * card (title / content / "来自一位匿名朋友的今天" footer); ApiError 404 →
 * friendly "这张卡片不存在或已收回" page.
 */
export default function Share() {
  const { shareId } = useParams<{ shareId: string }>();
  return (
    <main className="page-placeholder">
      <h1>匿名卡片</h1>
      <p>TODO：分享页将在后续任务（Task 11）实现。shareId: {shareId}</p>
      <Link to="/">回到设备</Link>
    </main>
  );
}
