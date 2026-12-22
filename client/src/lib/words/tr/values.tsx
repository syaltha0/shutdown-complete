// Günlük değerler.
import type { values as EnglishArea } from '../en/values';

export const values: typeof EnglishArea = {
  values: {
    title: 'Değerler',
    about: 'Günün sonunda, bağlı kaldığın değerleri işaretle.',
    weekFocus: 'Bu hafta en çok dikkat edeceğin',
    empty: 'Nasıl yaşamak istediğini kısa cümlelerle yaz. Emin değilsen hazır bir listeyle başla, sonra dilediğin gibi değiştir.',
    starters: ['İsraf etmedim', 'Ahlaklı davrandım', 'Sabırlı oldum', 'Sözümü tuttum'],
    useStarters: 'Bu dördüyle başla',
    useFranklin: 'Franklin’in on üç erdemi',
    franklin: ['Ölçülülük', 'Sessizlik', 'Düzen', 'Kararlılık', 'Tutumluluk', 'Çalışkanlık', 'İçtenlik', 'Adalet', 'İtidal', 'Temizlik', 'Sükûnet', 'İffet', 'Tevazu'],
    name: 'Değer',
    placeholder: 'Örneğin: Konuşmadan önce dinledim',
    add: 'Ekle',
    rename: 'Yeniden adlandır',
    remove: 'Sil',
    removed: (name) => `${name} silindi`,
    actions: (name) => `${name} / İşlemler`,
    keptDays: (n) => `${n} gün işaretli`,
    today: 'Bugünün değerleri',
    thatDay: 'O günün değerleri',
    open: 'Tüm değerler',
  },
};
