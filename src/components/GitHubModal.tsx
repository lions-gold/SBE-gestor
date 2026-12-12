import React, { useEffect, useState } from 'react';
import {
  Github,
  Check,
  Copy,
  ExternalLink,
  GitBranch,
  Terminal,
  X,
  Sparkles,
  FileDown,
} from 'lucide-react';
import { useSubsectionTranslation } from './LanguageSettings';
import { downloadCloudflareDeployGuidePDF } from '../utils/cloudflareGuideExport';

interface GitHubModalProps {
  isOpen: boolean;
  onClose: () => void;
  userEmail: string;
}

export const GitHubModal: React.FC<GitHubModalProps> = ({ isOpen, onClose, userEmail }) => {
  const { tr } = useSubsectionTranslation('admin');
  const [copiedStep, setCopiedStep] = useState<number | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const copyToClipboard = (text: string, stepIndex: number) => {
    navigator.clipboard.writeText(text);
    setCopiedStep(stepIndex);
    setTimeout(() => setCopiedStep(null), 2500);
  };

  const gitCommands = `# 1. ${tr('Sube el proyecto a tu repositorio en GitHub:', 'Push the project to your GitHub repository:', '将项目推送到您的 GitHub 仓库：')}
git remote add origin https://github.com/${tr('TU_USUARIO', 'YOUR_USER', 'YOUR_USER')}/smith-solutions-ecommerce.git
git branch -M main
git push -u origin main

# 2. ${tr('Publicar en GitHub Pages (o deja que GitHub Actions lo haga en cada push):', 'Deploy to GitHub Pages (or let GitHub Actions automate on push):', '部署到 GitHub Pages（或通过 GitHub Actions 自动部署）：')}
npm run deploy:gh

# 3. ${tr('Conectar con Vercel App:', 'Connect with Vercel App:', '连接 Vercel 应用：')}
# ${tr('Importa el repo en vercel.com/new (detecta vercel.json y /api/* automáticamente)', 'Import repo at vercel.com/new (auto-detects vercel.json and /api/*)', '在 vercel.com/new 导入仓库（自动识别 vercel.json 与 /api/*）')}`;

  return (
    <div className="fixed inset-0 z-50 bg-[#0B0F1E]/84 backdrop-blur-md flex items-center justify-center p-4">
      <div className="aurora-glass-deep aurora-enter rounded-2xl max-w-xl w-full p-6 shadow-2xl space-y-5 text-xs text-slate-300">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-cyan-400/15 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#22D3EE]/12 border border-[#22D3EE]/30 flex items-center justify-center text-[#22D3EE]">
              <Github className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-semibold text-[#F1F5F9] text-base font-display">
                {tr('Conectar GitHub Pages & Vercel App', 'Connect GitHub Pages & Vercel App', '连接 GitHub Pages 与 Vercel')}
              </h3>
              <span className="text-slate-400 text-xs">
                {tr('Cuenta:', 'Account:', '账号：')} {userEmail}
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-cyan-400/10 transition-colors"
            aria-label={tr('Cerrar', 'Close', '关闭')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Local Git Status */}
        <div className="bg-[#0B0F1E]/80 p-3.5 rounded-xl border border-cyan-400/15 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#F1F5F9] flex items-center gap-1.5">
              <GitBranch className="w-4 h-4 text-[#22D3EE]" />
              {tr('Estado de Despliegue:', 'Deployment Status:', '部署状态：')}
            </span>
            <span className="font-mono text-[#34D399] font-bold">
              {tr('Cloudflare + Vercel + GitHub Listos', 'Cloudflare + Vercel + GitHub Ready', 'Cloudflare + Vercel + GitHub 已就绪')}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px] pt-1 text-slate-400 border-t border-cyan-400/15">
            <div>
              <span>{tr('Rama activa:', 'Active branch:', '当前分支：')}</span>{' '}
              <span className="text-[#F1F5F9] font-mono font-medium">main</span>
            </div>
            <div>
              <span>{tr('Cloudflare Pages:', 'Cloudflare Pages:', 'Cloudflare Pages：')}</span>{' '}
              <span className="text-[#F1F5F9] font-mono font-medium">wrangler.toml + functions/</span>
            </div>
            <div>
              <span>{tr('Correo Git:', 'Git Email:', 'Git 邮箱：')}</span>{' '}
              <span className="text-[#F1F5F9] font-mono font-medium truncate block">{userEmail}</span>
            </div>
            <div>
              <span>{tr('Serverless Vercel:', 'Vercel Serverless:', 'Vercel 无服务器函数：')}</span>{' '}
              <span className="text-[#F1F5F9] font-mono font-medium">vercel.json + /api/*</span>
            </div>
          </div>
        </div>

        {/* Method 1 */}
        <div className="bg-[#0B0F1E]/75 p-4 rounded-xl border border-[#8B5CF6]/30 space-y-2">
          <div className="flex items-center gap-2 text-[#22D3EE] font-semibold text-sm">
            <Sparkles className="w-4 h-4 text-[#8B5CF6]" />
            <h4>
              {tr(
                'Método 1: Exportación Directa (Recomendado)',
                'Method 1: Direct Export (Recommended)',
                '方式一：一键直接导出（推荐）'
              )}
            </h4>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            {tr(
              `Puedes hacer clic en el botón "Export" o "Push to GitHub" para crear el repositorio automáticamente bajo tu cuenta `,
              `Click "Export" or "Push to GitHub" to create the repository automatically under `,
              `点击顶部工具栏的 "Export" 或 "Push to GitHub" 即可自动在您的账号下创建仓库：`
            )}
            <code className="text-cyan-300 font-mono">{userEmail}</code>.
          </p>
        </div>

        {/* Method 2 */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-white flex items-center gap-1.5 text-xs">
              <Terminal className="w-4 h-4 text-cyan-400" />
              {tr(
                'Método 2: Comandos de Vinculación Remota (CLI)',
                'Method 2: Remote Linking Commands (CLI)',
                '方式二：命令行关联推送 (CLI)'
              )}
            </span>
            <button
              onClick={() => copyToClipboard(gitCommands, 1)}
              className="text-cyan-300 hover:text-cyan-200 flex items-center gap-1 text-[11px] font-medium"
            >
              {copiedStep === 1 ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-400">{tr('¡Copiado!', 'Copied!', '已复制！')}</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>{tr('Copiar Comandos', 'Copy Commands', '复制命令')}</span>
                </>
              )}
            </button>
          </div>

          <pre className="p-3 bg-[#0B0F1E]/90 rounded-lg border border-cyan-400/20 text-[11px] font-mono text-cyan-200 overflow-x-auto">
            {gitCommands}
          </pre>
        </div>

        {/* Actions */}
        <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-cyan-400/15">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={downloadCloudflareDeployGuidePDF}
              className="px-3.5 py-2 rounded-xl border border-cyan-400/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-200 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors"
            >
              <FileDown className="w-3.5 h-3.5 text-[#22D3EE]" />
              <span>
                {tr(
                  'Descargar Guía PDF Cloudflare',
                  'Download Cloudflare PDF Guide',
                  '下载 Cloudflare 部署 PDF 指南'
                )}
              </span>
            </button>
            <a
              href="https://github.com/new"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-[#22D3EE] hover:text-cyan-200 flex items-center gap-1.5 underline underline-offset-4"
            >
              <span>{tr('Crear repo en GitHub.com', 'Create repo on GitHub.com', '前往 GitHub.com 新建仓库')}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <button
            onClick={onClose}
            className="px-4 py-2 aurora-btn-primary rounded-xl text-xs"
          >
            {tr('Entendido', 'Got it', '知道了')}
          </button>
        </div>
      </div>
    </div>
  );
};
