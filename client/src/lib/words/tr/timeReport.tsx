// Zaman raporları ve plan ile gerçekleşen süre karşılaştırmaları.
import type { timeReport as EnglishArea } from '../en/timeReport';

export const timeReport: typeof EnglishArea = {
 planActualHelp: "Planlanan bloklar ve gerçek odak: ince şerit odaklandığın zamanı gösterir. Ayrıntılar için dokun.",

  timeReport: {
    weekSummary: 'Zaman nereye gitti?', fullReport: 'Tam rapor',
    title: 'Zaman raporu', empty: 'Bu dönemde henüz zaman bloğu yok.',
    thisWeek: 'Bu hafta', lastWeek: 'Geçen hafta', thisMonth: 'Bu ay', lastMonth: 'Geçen ay', custom: 'Özel aralık',
    from: 'Başlangıç', to: 'Bitiş', invalidRange: 'Başlangıç ve bitiş tarihlerini doğru sırayla seç.',
    total: 'Toplam süre', focus: 'Odak süresi', plan: 'Plana göre fark',
    planDetail: (planned, actual) => `Planlanan ${planned} · Gerçekleşen ${actual}`,
    byProject: 'Projeye göre', byKind: 'Blok türüne göre', byDay: 'Güne göre', activeDays: 'Blok olan günler',
    byLabel: 'Etikete göre', noProject: 'Proje yok', noLabel: 'Etiket yok', other: 'Diğer etiketler',
    label: 'Etiket', project: 'Proje', hours: 'Saat', share: 'Pay',
    clearProject: (project) => `Filtreyi kaldır: ${project}`,
    hoursValue: (value) => `${value} sa`,
    export: 'CSV olarak indir', csvColumns: ['Tarih', 'Başlangıç', 'Bitiş', 'Dakika', 'Saat', 'Tür', 'Proje', 'Etiket', 'Odak süresi (dk)'],
  },
  planReal: 'Plan ve gerçek',
  estimateCalibration: 'Son 90 gündeki görev tahminleri',
  estimateRatio: 'Ortanca süre ÷ tahmin',
  planRealEmpty: 'Birkaç hafta plan yapıp yeniden çizdikçe planlarının nasıl tuttuğunu burada görürsün.',
  revisedDays: (r, n) => `Plan ${n} günden ${r} tanesinde yeniden çizildi`,
  neverRevised: (n) => `Planlı ${n} günün hiçbirinde planı yeniden çizmen gerekmedi.`,
  breakWindow: (a, b) => `, en çok ${a}–${b} arasında`,
  overrun: (name, pct, n) => `${name} blokları plandan %${pct} uzun sürüyor (${n} kez).`,
  halves: (m, a) => `Sabah planları %${m}, öğleden sonra planları %${a} oranında tuttu.`,
  deepDone: (pct, done, planned) => `Planlanan derin odağın %${pct} kadarı yapıldı (${done} / ${planned}).`,
  estHint: (pct, n) => `Bunun gibi bloklar plandan %${pct} uzun sürdü (${n} kez).`,
  estApply: (d) => `${d} yap`,
  cardTitle: 'Günün kartı', cardAbout: 'Biten günün bir resmi; sakla ya da paylaş.', cardSave: 'Resmi kaydet', cardShare: 'Paylaş',
  cardAlt: (d) => `${d} günün kartı: blokları, odak süresi, görevleri ve alışkanlıkları`,
};
