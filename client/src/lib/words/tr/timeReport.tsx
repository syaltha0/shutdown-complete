// Zaman raporları ve plan ile gerçekleşen süre karşılaştırmaları.
import type { timeReport as EnglishArea } from '../en/timeReport';

export const timeReport: typeof EnglishArea = {
 planActualHelp: "Planlanan bloklar ve gerçekleşen odak süresi. İnce şerit, odaklandığın saatleri gösterir. Ayrıntılar için şeride dokun.",

  timeReport: {
    weekSummary: 'Zaman nereye gitti?', fullReport: 'Tam rapor',
    title: 'Zaman raporu', empty: 'Bu dönemde henüz zaman bloğu yok.',
    thisWeek: 'Bu hafta', lastWeek: 'Geçen hafta', thisMonth: 'Bu ay', lastMonth: 'Geçen ay', custom: 'Özel aralık',
    from: 'Başlangıç', to: 'Bitiş', invalidRange: 'Bitiş tarihi, başlangıç tarihinden önce olamaz.',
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
  planRealEmpty: 'Birkaç hafta plan yapıp planlarını revize ettiğinde burada plana ne kadar uyduğunu görebilirsin.',
  revisedDays: (r, n) => `${n} günün ${r} tanesinde plan revize edildi`,
  neverRevised: (n) => `Plan yaptığın ${n} günün hiçbirinde revizyon gerekmedi.`,
  breakWindow: (a, b) => `, en çok ${a}–${b} arasında`,
  overrun: (name, pct, n) => `${name} blokları plandan %${pct} uzun sürüyor (${n} kez).`,
  halves: (m, a) => `Sabah planlarına %${m}, öğleden sonraki planlara %${a} oranında uyuldu.`,
  deepDone: (pct, done, planned) => `Planlanan derin odak süresinin %${pct} kadarı gerçekleşti (${done} / ${planned}).`,
  estHint: (pct, n) => `Bunun gibi bloklar plandan %${pct} uzun sürdü (${n} kez).`,
  estApply: (d) => `${d} yap`,
  cardTitle: 'Günün kartı', cardAbout: 'Tamamlanan günün görselini sakla veya paylaş.', cardSave: 'Resmi kaydet', cardShare: 'Paylaş',
  cardAlt: (d) => `${d} için gün kartı: bloklar, odak süresi, görevler ve alışkanlıklar`,
};
