import { Component, type ReactNode } from 'react';

export class CanvasBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.warn('3D sky disabled:', e); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}
