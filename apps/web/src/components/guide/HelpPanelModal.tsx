import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, HelpCircle, RotateCcw, Search, X } from 'lucide-react';
import { GUIDE_TOPICS } from './guideContent';
import { GuideMarkdown } from './GuideMarkdown';

interface HelpPanelModalProps {
  isOpen: boolean;
  initialTopicId?: string | null;
  onClose: () => void;
  onRestartTour?: () => void;
}

export const HelpPanelModal: React.FC<HelpPanelModalProps> = ({
  isOpen,
  initialTopicId,
  onClose,
  onRestartTour,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTopicId, setSelectedTopicId] = useState<string>(
    initialTopicId || GUIDE_TOPICS[0].id
  );
  const modalRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialTopicId && GUIDE_TOPICS.some((t) => t.id === initialTopicId)) {
      setSelectedTopicId(initialTopicId);
    }
  }, [initialTopicId]);

  useEffect(() => {
    if (!isOpen) return;

    // Focus input on open
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 50);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }

      // Simple focus trap inside modal
      if (e.key === 'Tab' && modalRef.current) {
        const focusables = modalRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (e.shiftKey && document.activeElement === first) {
          last.focus();
          e.preventDefault();
        } else if (!e.shiftKey && document.activeElement === last) {
          first.focus();
          e.preventDefault();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const filteredTopics = GUIDE_TOPICS.filter((topic) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      topic.title.toLowerCase().includes(q) ||
      topic.summary.toLowerCase().includes(q) ||
      topic.content.toLowerCase().includes(q) ||
      topic.tags.some((t) => t.toLowerCase().includes(q))
    );
  });

  const activeTopic =
    GUIDE_TOPICS.find((t) => t.id === selectedTopicId) || filteredTopics[0] || GUIDE_TOPICS[0];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0C0D10]/80 backdrop-blur-md p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-modal-title"
      data-testid="help-panel-modal"
    >
      <div
        ref={modalRef}
        className="flex h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#15171C] text-[#F5F6FA] shadow-2xl"
      >
        {/* Header */}
        <div className="flex h-14 items-center justify-between border-b border-white/10 bg-[#1F222A] px-5">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FF7849]/15 text-[#FF7849]">
              <HelpCircle className="h-5 w-5" />
            </div>
            <div>
              <h2 id="help-modal-title" className="text-base font-bold text-[#F5F6FA]">
                Pusat Bantuan & Panduan Pengguna
              </h2>
              <p className="text-xs text-[#A6ABB8]">Konsep, alur kerja, standar produksi, & QC</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onRestartTour && (
              <button
                type="button"
                data-testid="help-restart-tour-btn"
                onClick={() => {
                  onClose();
                  onRestartTour();
                }}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-[#15171C] px-3 text-xs font-medium text-[#F5F6FA] transition hover:border-[#FF7849]/50 hover:bg-[#FF7849]/10"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[#FF7849]" />
                Mulai Tur Panduan
              </button>
            )}
            <button
              type="button"
              data-testid="help-modal-close-btn"
              onClick={onClose}
              aria-label="Tutup Jendela Bantuan"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#A6ABB8] transition hover:bg-white/10 hover:text-[#F5F6FA]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Content Body: Sidebar + Main Content */}
        <div className="flex flex-1 overflow-hidden">
          {/* Left Sidebar: Search & Topic List */}
          <div className="flex w-72 flex-col border-r border-white/10 bg-[#111317]">
            {/* Search Input */}
            <div className="p-3 border-b border-white/10">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-[#A6ABB8]" />
                <input
                  ref={searchInputRef}
                  type="text"
                  data-testid="help-search-input"
                  placeholder="Cari topik bantuan... (mis: DMX, LED)"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#1F222A] pl-8 pr-3 py-1.5 text-xs text-[#F5F6FA] placeholder-[#A6ABB8] focus:border-[#FF7849] focus:outline-none focus:ring-1 focus:ring-[#FF7849]"
                />
              </div>
            </div>

            {/* Topic List */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1" data-testid="help-topic-list">
              {filteredTopics.length === 0 ? (
                <p className="p-4 text-center text-xs text-[#A6ABB8]">Tidak ada topik ditemukan.</p>
              ) : (
                filteredTopics.map((topic) => {
                  const isSelected = topic.id === activeTopic?.id;
                  return (
                    <button
                      key={topic.id}
                      type="button"
                      data-testid={`help-topic-item-${topic.id}`}
                      onClick={() => setSelectedTopicId(topic.id)}
                      className={`flex w-full flex-col items-start rounded-xl p-2.5 text-left transition ${
                        isSelected
                          ? 'bg-[#FF7849]/15 border border-[#FF7849]/40 text-[#F5F6FA]'
                          : 'text-[#A6ABB8] hover:bg-white/5 hover:text-[#F5F6FA]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 w-full">
                        <BookOpen className={`h-3.5 w-3.5 shrink-0 ${isSelected ? 'text-[#FF7849]' : 'text-[#A6ABB8]'}`} />
                        <span className="text-xs font-semibold truncate flex-1">{topic.title}</span>
                      </div>
                      <span className="mt-1 text-[10px] text-[#A6ABB8] line-clamp-1">{topic.summary}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Main Panel: Active Topic Markdown/Details */}
          <div className="flex-1 overflow-y-auto p-6 bg-[#15171C]" data-testid="help-topic-detail">
            {activeTopic ? (
              <article className="prose prose-invert max-w-none text-sm text-[#F5F6FA]">
                <div className="mb-4 border-b border-white/10 pb-3">
                  <span className="inline-block rounded-full bg-[#FF7849]/20 px-2 py-0.5 text-[10px] font-semibold text-[#FF7849]">
                    {activeTopic.category}
                  </span>
                  <h1 className="mt-2 text-xl font-bold text-[#F5F6FA]">{activeTopic.title}</h1>
                  <p className="mt-1 text-xs text-[#A6ABB8]">{activeTopic.summary}</p>
                </div>

                <GuideMarkdown source={activeTopic.content} />

                {activeTopic.tags.length > 0 && (
                  <div className="mt-6 flex flex-wrap gap-1.5 border-t border-white/10 pt-4">
                    {activeTopic.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md bg-white/5 px-2 py-0.5 text-[10px] text-[#A6ABB8]"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
              </article>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-[#A6ABB8]">
                Pilih topik di sebelah kiri untuk membaca panduan.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
