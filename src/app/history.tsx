import { LegendList } from '@legendapp/list/react-native';
import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  type AgendaItem,
  AgendaListHeader,
  buildAgendaModel,
  type CalendarEvent,
  type CalendarStatus,
  dayRowDividerAlphaMultiplier,
  fetchAgendaCalendarEvents,
  mergeCalendarEvents,
  renderAgendaItem,
  renderAgendaSeparator,
  sortCalendarEvents,
  withAlphaMultiplier,
} from '@/components/agenda';
import { useTheme } from '@/hooks/use-theme';
import { addDays, startOfDay } from '@/lib/calendar-event-range';
import { useHiddenCalendarIds } from '@/lib/calendar-visibility';

const initialHistoryDays = 30;
const historyChunkDays = 120;

/** Past days in chronological order, opened at yesterday and paging further back on scroll up. */
export default function HistoryPage() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const hiddenCalendarIds = useHiddenCalendarIds();
  // Fixed for the lifetime of the screen so the list does not shift if the day rolls over.
  const [windowEnd] = useState(() => startOfDay(new Date()));
  const [windowStart, setWindowStart] = useState(() => addDays(windowEnd, -initialHistoryDays));
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [calendarStatus, setCalendarStatus] = useState<CalendarStatus>('loading');
  const calendarRevisionRef = useRef(0);
  const isLoadingMoreRef = useRef(false);

  const refreshCalendarEvents = useCallback(async () => {
    const revision = calendarRevisionRef.current;
    const result = await fetchAgendaCalendarEvents(windowStart, windowEnd);
    setCalendarStatus(result.status);
    if (result.events != null && revision === calendarRevisionRef.current) {
      setCalendarEvents(sortCalendarEvents(result.events));
    }
  }, [windowStart, windowEnd]);

  useFocusEffect(
    useCallback(() => {
      void refreshCalendarEvents();
    }, [refreshCalendarEvents])
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        void refreshCalendarEvents();
      }
    });

    return () => subscription.remove();
  }, [refreshCalendarEvents]);

  async function loadEarlierDays() {
    if (isLoadingMoreRef.current || calendarStatus !== 'ready') {
      return;
    }

    isLoadingMoreRef.current = true;
    try {
      const nextWindowStart = addDays(windowStart, -historyChunkDays);
      const result = await fetchAgendaCalendarEvents(nextWindowStart, windowStart);

      if (result.events != null) {
        const newEvents = result.events;
        calendarRevisionRef.current += 1;
        setCalendarEvents((currentEvents) => sortCalendarEvents(mergeCalendarEvents(currentEvents, newEvents)));
        setWindowStart(nextWindowStart);
      }
    } finally {
      isLoadingMoreRef.current = false;
    }
  }

  const agendaModel = useMemo(
    () => buildAgendaModel(windowStart, windowEnd, calendarEvents.filter((event) => !hiddenCalendarIds.has(event.calendarId))),
    [calendarEvents, windowStart, windowEnd, hiddenCalendarIds]
  );
  const stickyWeekHeaderIndices = useMemo(
    () => agendaModel.items.flatMap((item, index) => item.type === 'weekHeader' ? [index] : []),
    [agendaModel.items]
  );
  const dayRowDividerColor = withAlphaMultiplier(theme.border, dayRowDividerAlphaMultiplier);
  const renderThemedAgendaSeparator = useCallback(
    ({ leadingItem, trailingItem }: { leadingItem: AgendaItem; trailingItem?: AgendaItem }) =>
      renderAgendaSeparator({ leadingItem, trailingItem }, dayRowDividerColor),
    [dayRowDividerColor]
  );

  return (
    <>
      <Stack.Screen options={{ title: 'History' }} />
      <LegendList
        data={agendaModel.items}
        ItemSeparatorComponent={renderThemedAgendaSeparator}
        ListHeaderComponent={<AgendaListHeader borderStyle={{ borderColor: theme.border }} status={calendarStatus} />}
        renderItem={renderAgendaItem}
        keyExtractor={(item) => item.id}
        stickyHeaderIndices={stickyWeekHeaderIndices}
        recycleItems
        initialScrollAtEnd
        maintainVisibleContentPosition
        bounces={Platform.OS === 'ios'}
        alwaysBounceVertical={Platform.OS === 'ios'}
        overScrollMode="never"
        scrollEventThrottle={16}
        onStartReached={loadEarlierDays}
        onStartReachedThreshold={0.6}
        showsVerticalScrollIndicator={false}
        estimatedItemSize={96}
        contentContainerStyle={{ paddingBottom: insets.bottom }}
        style={{ flex: 1, backgroundColor: theme.background }}
      />
    </>
  );
}
