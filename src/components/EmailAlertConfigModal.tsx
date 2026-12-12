import React, { useEffect } from 'react';
import {
  Product,
  Sale,
  EmailAlertConfig,
  StockAlertEmailLog,
  StoreEmailConfig,
  StoreTenant,
} from '../types';
import { Mail, X } from 'lucide-react';
import { EmailProviderConfigPanel } from './EmailProviderConfigPanel';
import { useSubsectionTranslation } from './LanguageSettings';

interface EmailAlertConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: EmailAlertConfig;
  onSaveConfig: (newConfig: EmailAlertConfig) => void;
  products: Product[];
  sales?: Sale[];
  exchangeRate: number;
  emailLogs: StockAlertEmailLog[];
  onTriggerTestEmail?: (customEmail?: string) => void;
  onClearLogs?: () => void;
  activeStore?: StoreTenant | null;
  onLogsUpdated?: (logs: StockAlertEmailLog[]) => void;
}

export const EmailAlertConfigModal: React.FC<EmailAlertConfigModalProps> = ({
  isOpen,
  onClose,
  onSaveConfig,
  products,
  sales = [],
  exchangeRate,
  activeStore = null,
  onLogsUpdated,
}) => {
  const { tr } = useSubsectionTranslation('warehouse');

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

  const storeId = activeStore?.id || 'default-warehouse';
  const ownerUid = activeStore?.ownerUid || '';
  const storeName =
    activeStore?.storeName || tr('Almacén & POS', 'Warehouse & POS', '仓库与 POS');

  const handleSyncedSave = (storeCfg: StoreEmailConfig) => {
    onSaveConfig({
      recipientEmail: storeCfg.recipientEmail,
      secondaryEmail: storeCfg.secondaryEmail || undefined,
      isEnabled: storeCfg.isEnabled,
      frequency: storeCfg.alertFrequency,
      notifyOnPOS: storeCfg.notifyOnPOS,
      notifyOnManualAdjustment: storeCfg.notifyOnManualAdjustment,
    });
  };

  return (
    <div className="fixed inset-0 z-[70] bg-[#0B0F1E]/84 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="aurora-glass-deep border-[#22D3EE]/25 w-full sm:max-w-3xl max-h-[92dvh] rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden safe-area-bottom"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-email-title"
      >
        {/* Header */}
        <div className="bg-[#0B0F1E]/85 px-4 sm:px-6 py-4 border-b border-[#22D3EE]/15 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-[#22D3EE]/12 border border-[#22D3EE]/25 text-[#22D3EE] shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="modal-email-title"
                className="font-semibold text-[#F1F5F9] text-base sm:text-lg font-display truncate"
              >
                {tr(
                  'Configuración de Correo (SMTP / Resend)',
                  'Email Configuration (SMTP / Resend)',
                  '邮件配置 (SMTP / Resend)'
                )}
              </h2>
              <p className="text-xs text-[#94A3B8] truncate">
                {tr(
                  'Alertas de stock crítico y reportes de ventas',
                  'Critical stock alerts and sales reports',
                  '低库存预警与销售报告'
                )}{' '}
                · {storeName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#94A3B8] hover:text-[#F1F5F9] rounded-xl hover:bg-[#141A33] transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center shrink-0"
            title={tr('Cerrar ventana', 'Close window', '关闭窗口')}
            aria-label={tr('Cerrar ventana', 'Close window', '关闭窗口')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 text-[#F1F5F9]">
          <EmailProviderConfigPanel
            storeId={storeId}
            ownerUid={ownerUid}
            storeName={storeName}
            exchangeRate={exchangeRate}
            products={products}
            sales={sales}
            compact
            onConfigSaved={handleSyncedSave}
            onLogsUpdated={onLogsUpdated}
          />
        </div>

        {/* Footer */}
        <div className="bg-[#0B0F1E]/85 px-4 sm:px-6 py-3 border-t border-[#22D3EE]/15 flex items-center justify-between text-xs text-[#94A3B8] shrink-0">
          <span className="truncate pr-2">
            {tr(
              'Smith Solutions E-Commerce · Envío seguro vía servidor',
              'Smith Solutions E-Commerce · Secure server delivery',
              'Smith Solutions E-Commerce · 安全服务端投递'
            )}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 aurora-btn-secondary rounded-xl font-medium min-h-[44px]"
          >
            {tr('Cerrar', 'Close', '关闭')}
          </button>
        </div>
      </div>
    </div>
  );
};
