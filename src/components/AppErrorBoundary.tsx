import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { getSavedLanguageClient, translateByLang } from '../i18n/LanguageContext';

interface State {
  hasError: boolean;
  message: string;
}

export class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    const lang = getSavedLanguageClient();
    return {
      hasError: true,
      message:
        error?.message ||
        translateByLang(
          lang,
          'Error inesperado en la interfaz.',
          'Unexpected interface error.',
          '界面发生意外错误。'
        ),
    };
  }

  componentDidCatch(error: Error) {
    console.error('AppErrorBoundary captured error:', error);
  }

  render() {
    if (this.state.hasError) {
      const lang = getSavedLanguageClient();
      return (
        <div className="min-h-screen bg-[#0B0F1E] text-[#F1F5F9] flex items-center justify-center p-4">
          <div className="max-w-md w-full aurora-glass-deep rounded-2xl p-6 text-center space-y-4 shadow-2xl aurora-enter">
            <div className="w-12 h-12 rounded-xl bg-[#FB7185]/12 border border-[#FB7185]/35 flex items-center justify-center mx-auto text-[#FB7185]">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-semibold text-[#F1F5F9] font-display">
              {translateByLang(
                lang,
                'Recuperación automática · Smith Solutions',
                'Auto-Recovery · Smith Solutions',
                '自动恢复 · Smith Solutions'
              )}
            </h1>
            <p className="text-xs text-[#94A3B8] break-words leading-relaxed">
              {translateByLang(
                lang,
                `Se detectó un fallo puntual en un módulo (${this.state.message}). Tus datos locales de inventario, caja y modo offline permanecen intactos.`,
                `A temporary module issue occurred (${this.state.message}). Your local inventory, cash register, and offline backup data remain intact.`,
                `检测到模块出现临时异常 (${this.state.message})。您的本地库存、收银和离线备份数据均安全无损。`
              )}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full py-2.5 min-h-[44px] rounded-xl aurora-btn-primary text-xs flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>
                {translateByLang(lang, 'Recargar plataforma', 'Reload platform', '重新加载平台')}
              </span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
