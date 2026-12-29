// Sınav planlama ve çalışma oturumları.
import type { exams as EnglishArea } from '../en/exams';

export const exams: typeof EnglishArea = {
  examSessions: 'Çalışma oturumlarını göster',
  examPlan: 'Sınav planla', examTitle: 'Sınava hazırlık planı', examReplanTitle: (n) => `Yeniden dağıt: ${n}`,
  examAbout: 'Çalışma oturumları sınavdan önceki günlerde, aşağıdaki saat aralığında bloklarından ve takvim etkinliklerinden kalan boş zamanlara yerleşir. Son günler tekrara ayrılır. Oturumları yeniden dağıtırsan geçmiştekiler değişmez.',
  examName: 'Sınav', examNamePh: 'Fizik finali', examDate: 'Tarih',
  examTopics: 'Konular (her satıra bir konu)', examTopicsPh: 'Limit\nTürev\nİntegral',
  examDaily: 'Günde çalışma', examSession: 'Bir oturum', examFrom: 'En erken', examTo: 'En geç',
  examDays: 'Çalışılacak günler', examReview: 'Sondaki tekrar günleri',
  examFill: 'Planı görmek için sınavın adını yaz ve bugünden sonraki bir tarihi seç.',
  examNone: 'Bu saatler ve günler içinde sınavdan önce boş zaman yok.',
  examPreview: (n, d) => `${d} güne ${n} oturum`,
  examTight: 'Her konuya ayrı oturum ayıracak kadar zaman yok. Bazı konular aynı oturumda. Çalışma süreni veya gün sayısını artır.',
  examCreate: 'Günlere yerleştir', examReplan: 'Yeniden dağıt', examDone: (n) => `${n} oturum yerleştirildi.`,
  examReviewLabel: 'Genel tekrar', examAgain: 'tekrar',
  exams: 'Sınavlar', examLeft: (n) => (n === 0 ? 'bugün' : `${n} gün kaldı`), examRemove: (n) => `${n} sınavını kaldır`,
};
