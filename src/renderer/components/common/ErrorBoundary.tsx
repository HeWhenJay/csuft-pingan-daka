import { TriangleAlert } from 'lucide-react'
import { Component, type ReactNode } from 'react'

interface Props {
  moduleName: string
  children: ReactNode
}

interface State {
  hasError: boolean
  error: Error | null
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error(`[ErrorBoundary] ${this.props.moduleName} 模块崩溃:`, error, errorInfo)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
          <div className="glass p-8 rounded-2xl max-w-md space-y-4">
            <TriangleAlert aria-hidden size={32} className="mx-auto text-amber-300" />
            <h3 className="text-lg font-semibold text-white/80">
              {this.props.moduleName}模块加载失败
            </h3>
            <p className="text-sm text-[var(--text-secondary)]">
              请重启软件或重新进入该页面
            </p>
            {this.state.error && (
              <p className="text-xs break-all text-red-300 font-mono bg-black/20 rounded-lg p-2">
                {this.state.error.message}
              </p>
            )}
            <button
              onClick={() => window.location.reload()}
              className="btn-liquid px-4 py-2 text-sm"
            >
              重新加载
            </button>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
