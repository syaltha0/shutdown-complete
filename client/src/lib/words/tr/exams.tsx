// Sınav planlama ve çalışma oturumları.
import type { exams as EnglishArea } from '../en/exams';

export const exams: typeof EnglishArea = {
  examSessions: 'Çalışma oturumlarını göster',
  examPlan: 'Sınav planla', examTitle: 'Sınava hazırlık planı', examReplanTitle: (n) => `Yeniden dağıt: ${n}`,
  examAbout: 'Oturumlar, sınavdan önceki günlerde bloklarının arasındaki boş zamana, aşağıdaki saatler içinde yerleşir; son günler tekrar içindir. Sonra yeniden dağıtırsan geride kalanlar yerinde kalır.',
  examName: 'Sınav', examNamePh: 'Fizik finali', examDate: 'Tarih',
  examTopics: 'Konular, her satıra bir tane', examTopicsPh: 'Limit\nTürev\nİntegral',
  examDaily: 'Günde çalışma', examSession: 'Bir oturum', examFrom: 'En erken', examTo: 'En geç',
  examDays: 'Çalışılacak günler', examReview: 'Sondaki tekrar günleri',
  examFill: 'Planı görmek için sınava ad ver ve bugünden sonra bir tarih seç.',
  examNone: 'Bu saatler ve günler içinde sınavdan önce boş zaman yok.',
  examPreview: (n, d) => `${d} güne ${n} oturum`,
  examTight: 'her konuya ayrı oturum yetmiyor, bazı konular aynı oturumda. Daha uzun ya da daha çok gün çalış.',
  examCreate: 'Günlere yerleştir', examReplan: 'Yeniden dağıt', examDone: (n) => `${n} oturum yerleştirildi.`,
  examReviewLabel: 'Genel tekrar', examAgain: 'tekrar',
  exams: 'Sınavlar', examLeft: (n) => (n === 0 ? 'bugün' : `${n} gün kaldı`), examRemove: (n) => `${n} sınavını kaldır`,
};
