// Dersler, değerlendirmeler ve notlar.
import type { grades as EnglishArea } from '../en/grades';

export const grades: typeof EnglishArea = {
  grades: {
    title: 'Ders notları', empty: 'Notlarını takip etmek için bir ders ekle. Gelecek değerlendirmelerde hangi notlara ihtiyacın olduğunu gör.',
    addCourse: 'Ders ekle', addFirst: 'İlk dersini ekle', useSubjects: 'Sınav derslerini kullan', untitled: 'Adsız ders',
    addFromExams: 'Sınavlardan ekle', importExam: (name: string) => `${name} sınavından ders ekle`,
    linkedExam: (name: string) => `${name} sınavının bağlı olduğu dersi aç`,
    pendingScores: 'Notu girilecek değerlendirmeler', enterScore: (name: string) => `${name} için not gir`,
    moreScores: (count: number) => `+${count} tane daha`,
    examScore: (score: string) => `Not ${score}`, examAverage: (average: string) => `Ders ortalaması ${average}`,
    overall: 'Genel ortalama', current: 'Güncel ortalama', courses: 'Etkin dersler', next: 'Sıradaki değerlendirme', noGrade: '—',
    scale: 'Not ölçeği', percent: '0–100', gpa4: '4,0', custom: 'Özel', scaleMax: 'En yüksek not',
    courseName: 'Ders adı', target: 'Hedef', credits: 'Kredi', completedWeight: 'Notu girilen değerlendirmelerin ağırlığı',
    completed: (value: string) => `%${value} notlandı`, targetValue: (value: string) => `Hedef ${value}`,
    needed: (value: string) => `Kalan değerlendirmelerde en az ${value} ortalama tutturman gerek`, secured: 'Hedef şimdiden garantide',
    impossible: 'Bu hedefe artık ulaşılamıyor', noWeights: 'Gereken notu görmek için ağırlıkları gir',
    weightWarning: (value: string) => `Ağırlıkların toplamı %${value}. Toplam %100 olmalı.`,
    partName: 'Değerlendirme', weight: 'Ağırlık (%)', score: 'Not', date: 'Tarih',
    partGroup: (index: number) => `Değerlendirme ${index}`, partField: (field: string, index: number) => `${field} · ${index}`,
    addPart: 'Değerlendirme ekle', removePart: 'Değerlendirmeyi kaldır',
    assumedScore: 'Kalanların tahmini ortalaması', projected: (value: string) => `Tahmini dönem sonu notu: ${value}`,
    archive: 'Arşivle', unarchive: 'Arşivden çıkar', archived: 'Arşivlenen dersler',
    delete: 'Dersi sil', deleteQuestion: 'Ders silinsin mi?', deleteConfirm: 'Sil',
    deleteMessage: (name: string) => `${name} dersinin tüm değerlendirmeleri ve notları silinecek.`,
    loadError: 'Notlar yüklenemedi.',
  },
};
