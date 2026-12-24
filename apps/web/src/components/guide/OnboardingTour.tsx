import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Sparkles, X } from 'lucide-react';

export interface TourStep {
  /** CSS selector of the UI area to highlight; missing elements are skipped gracefully. */
  selector?: string;
  title: string;
  description: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    title: 'Selamat datang di PrismLux Studio',
    description:
      'Aplikasi ini merencanakan produksi show dengan ukuran nyata 1:1: projector, LED Wall, lampu DMX, audio, serta kabel sinyal dan power. Tur ini 6 langkah.',
  },
  {
    selector: '[data-testid="left-tool-rail"]',
    title: 'Rail alat (kiri)',
    description: 'Mulai dari sini: impor venue, Draw Floor untuk menggambar lantai, dan Calibrate untuk memastikan skala model 1:1.',
  },
  {
    selector: '[aria-label="Scene layers"]',
    title: 'Daftar objek',
    description:
      'Semua perangkat ada di satu daftar, dikelompokkan per kategori: Display, Lighting, Atmosphere, Audio, Control & Power. Pilih item untuk mengeditnya.',
  },
  {
    selector: 'canvas',
    title: 'Viewport 3D',
    description: 'Geser dengan G, putar dengan R, arahkan projector dengan T. Tombol 1–0 mengganti sudut kamera.',
  },
  {
    selector: '[aria-label="Play Dock mapping pipeline"]',
    title: 'Play Dock',
    description: 'Urutan kerja dari venue sampai show. Shift+` membuka atau menutupnya.',
  },
  {
    selector: '[data-testid="topbar-help-btn"]',
    title: 'Bantuan (F1)',
    description: 'Buka Bantuan kapan saja untuk alur kerja, aturan DMX/power/LED, arti peringatan, dan pintasan. Tur ini bisa diulang dari sana.',
  },
];

function useTargetRect(selector: string | undefined, active: boolean): DOMRect | null {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useEffect(() => {
    if (!active || !selector) {
      setRect(null);
      return;
    }
    const update = () => {
      const el = document.querySelector(selector);
      const r = el?.getBoundingClientRect();
      setRect(r && r.width > 0 && r.height > 0 ? r : null);
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [selector, active]);
  return rect;
}

interface OnboardingTourProps {
  isOpen: boolean;
  onComplete: () => void;
  onSkip: () => void;
}

export const OnboardingTour: React.FC<OnboardingTourProps> = ({
  isOpen,
  onComplete,
  onSkip,
}) => {
  const [currentStep, setCurrentStep] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setCurrentStep(0);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onSkip();
      } else if (e.key === 'ArrowRight') {
        if (currentStep < TOUR_STEPS.length - 1) {
          setCurrentStep((s) => s + 1);
        } else {
          onComplete();
        }
      } else if (e.key === 'ArrowLeft') {
        if (currentStep > 0) {
          setCurrentStep((s) => s - 1);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, currentStep, onSkip, onComplete]);

  const step = TOUR_STEPS[currentStep];
  const rect = useTargetRect(step?.selector, isOpen);

  if (!isOpen) return null;

  const isLast = currentStep === TOUR_STEPS.length - 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0C0D10]/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Tur Pengenalan PrismLux"
      data-testid="onboarding-tour-modal"
    >
      {rect && (
        <div
          aria-hidden="true"
          data-testid="tour-highlight"
          className="pointer-events-none fixed rounded-xl border-2 border-[#FF7849] shadow-[0_0_0_4px_rgba(255,120,73,0.25)]"
          style={{ left: rect.left - 4, top: rect.top - 4, width: rect.width + 8, height: rect.height + 8 }}
        />
      )}
      <div className="relative w-full max-w-md overflow-hidden rounded-2xl border border-[#FF7849]/40 bg-[#15171C] p-6 text-[#F5F6FA] shadow-2xl">
        {/* Header indicator */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#FF7849]" />
            <span className="text-xs font-bold uppercase tracking-wider text-[#FF7849]">
              Tur Pengenalan • Langkah {currentStep + 1} dari {TOUR_STEPS.length}
            </span>
          </div>
          <button
            type="button"
            data-testid="tour-skip-btn"
            onClick={onSkip}
            aria-label="Lewati tur"
            className="flex h-6 w-6 items-center justify-center rounded-lg text-[#A6ABB8] transition hover:bg-white/10 hover:text-[#F5F6FA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="py-4 space-y-2">
          <h3 className="text-base font-bold text-[#F5F6FA]">{step.title}</h3>
          <p className="text-xs text-[#A6ABB8] leading-relaxed">{step.description}</p>
        </div>

        {/* Controls */}
        <div className="flex items-center justify-between pt-4 border-t border-white/10">
          <button
            type="button"
            data-testid="tour-prev-btn"
            disabled={currentStep === 0}
            onClick={() => setCurrentStep((s) => s - 1)}
            className="flex min-h-[24px] items-center gap-1 text-xs font-semibold text-[#A6ABB8] hover:text-[#F5F6FA] disabled:opacity-30 disabled:pointer-events-none"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Sebelumnya
          </button>

          <div className="flex items-center gap-1.5">
            {TOUR_STEPS.map((_, i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-all ${
                  i === currentStep ? 'w-4 bg-[#FF7849]' : 'w-1.5 bg-white/20'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            data-testid="tour-next-btn"
            onClick={() => {
              if (isLast) {
                onComplete();
              } else {
                setCurrentStep((s) => s + 1);
              }
            }}
            className="flex min-h-[24px] items-center gap-1.5 rounded-xl bg-[#FF7849] px-3 py-1.5 text-xs font-bold text-[#0C0D10] shadow-md transition hover:bg-[#ff8a61]"
          >
            {isLast ? (
              <>
                Selesai <Check className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                Lanjut <ArrowRight className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
