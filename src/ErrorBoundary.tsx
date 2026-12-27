import { Component, type ReactNode } from 'react'

/** 화면을 그리다 난 오류로 앱 전체가 흰 화면이 되지 않게 한다. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError = () => ({ failed: true })
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main role="alert">
        <h1>화면을 표시하지 못했어요</h1>
        <p>저장한 내용은 이 기기에 그대로 있어요. 새로고침해 주세요.</p>
        <button type="button" className="primary" onClick={() => location.reload()}>새로고침</button>
      </main>
    )
  }
}
