// Geri sayımlar ve yaklaşan tarihler.
import type { countdown as EnglishArea } from '../en/countdown';

export const countdown: typeof EnglishArea = {
  cdTitle: 'Geri sayım', cdNone: 'Geri sayım için sınav, tatil veya doğum günü gibi bir tarih ekle.',
  cdNext: (name, n) => (n === 0 ? `${name} bugün` : `${name}: ${n} gün kaldı`),
  cdAdd: 'Ekle', cdName: 'Ne', cdNamePh: 'Matematik sınavı, tatil, Ece’nin doğum günü', cdTime: 'Saat (isteğe bağlı)',
  cdToday: 'Bugün', cdDays: () => 'gün kaldı', cdHours: () => 'saat kaldı',
  cdWeeks: (w, d) => `${w} hafta${d ? ` ${d} gün` : ''}`,
  cdPassed: 'Geçenler', 
  cdNew: 'Yeni geri sayım', cdEditTitle: 'Geri sayımı değiştir', cdEdit: 'Değiştir', cdSave: 'Kaydet', cdDelete: 'Sil',
  cdFirst: 'Geri sayım başlat', cdFirstBody: 'Sınav, teslim, tatil ya da doğum günü için tarih ekle. Kaç gün kaldığını her baktığında gör.',
  cdKind: 'Tür', cdKinds: { exam: 'Sınav', due: 'Teslim', event: 'Etkinlik', birthday: 'Doğum günü', trip: 'Tatil' },
  cdYearly: 'Her yıl tekrar eder', cdEveryYear: 'her yıl',
  cdPrepare: 'Hazırlan', cdPlanned: 'Çalışma planı',
  cdPassedMeta: 'İstediğinde temizle.', cdAgo: (n) => (n === 1 ? 'dün' : `${n} gün önce`),
};
