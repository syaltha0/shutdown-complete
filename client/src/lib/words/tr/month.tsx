// Aylık plan, hedefler ve tarihler.
import type { month as EnglishArea } from '../en/month';

export const month: typeof EnglishArea = {
  monthFinding: (goalsDone, goals, shutdowns, deep) =>
    [goals ? `${goalsDone}/${goals} hedef tamam` : '', `${shutdowns} kapanış`, `${deep} derin odak`].filter(Boolean).join(' · '),
  mustDeliverMonth: 'Bu ayın amacı',
  monthCarry: {
    offer: (month, n) => `${month} ayından ${n} hedef`,
    title: (month) => `${month} ayında yarım kalanlar`,
    help: (month) => `Bu ay hâlâ önemli olanları seç. Seçmediklerin ${month} ayında kalır.`,
    confirm: (n) => `${n} hedefi devral`,
    leave: 'Hepsini bırak',
    done: (n) => `${n} hedef devralındı`,
    leftBehind: 'Hedefler geride bırakıldı',
  },
  monthGoals: 'Ay hedefleri',
  addMonthGoal: 'Bu aya hedef ekle',
  datesToRemember: 'Akılda tutulacak tarihler',
  addDate: 'Ekle',
  datePh: 'Sınav, son başvuru, seyahat, doğum günü',
  noDates: 'Henüz tarih yok',
  dateLabel: 'Tarih', whatLabel: 'Ne',
  monthDatesLess: 'Daha az tarih göster',
  monthDatesMore: (n: number) => `+${n} daha`,
  monthReminderCount: (n: number) => `${n} hatırlatma`,
  monthNotes: 'Ayın notları',
  monthNotesPh: 'Bu ay neyle ilgili, neyi korumalı, neyi bırakmalı',
  prevMonth: 'Önceki ay', nextMonth: 'Sonraki ay', thisMonth: 'Bu ay',
  monthCalendar: 'Ay görünümü',
  legendShutdown: 'Kapanış tamam', legendHabits: 'Yapılan alışkanlıklar', legendDate: 'Hatırlanacak tarih',
};
