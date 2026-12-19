// Aylık plan, hedefler ve tarihler.
import type { month as EnglishArea } from '../en/month';

export const month: typeof EnglishArea = {
  monthFinding: (goalsDone, goals, shutdowns, deep) =>
    [goals ? `${goalsDone}/${goals} hedef tamam` : '', `${shutdowns} kapanış`, `${deep} derin odak`].filter(Boolean).join(' · '),
  mustDeliverMonth: 'Bu ay ne için',
  monthGoals: 'Ay hedefleri',
  addMonthGoal: 'Aya bir hedef ekle',
  datesToRemember: 'Akılda tutulacak tarihler',
  addDate: 'Ekle',
  datePh: 'Sınav, teslim, seyahat, doğum günü',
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
