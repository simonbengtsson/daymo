import { type LegendListRenderItemProps } from '@legendapp/list/react-native';
import * as Calendar from 'expo-calendar';
import { useRouter } from 'expo-router';
import { Platform, Pressable, View } from 'react-native';

import { AppText } from '@/components/app-text';
import spacing from '@/components/spacer';
import { ThemedView } from '@/components/themed-view';
import { Colors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { addDays, getEventDayRange, isMultiDayRange, startOfDay, toDate } from '@/lib/calendar-event-range';

export type AgendaItem =
  | {
      id: string;
      type: 'weekHeader';
      label: string;
      continuationEvents: AgendaEvent[];
    }
  | {
      id: string;
      type: 'day';
      dayNumber: string;
      weekday: string;
      isToday: boolean;
      isPast: boolean;
      isWeekend?: boolean;
      events: AgendaEvent[];
    };

export type AgendaModel = {
  items: AgendaItem[];
};

export type AgendaEvent = {
  id: string;
  eventId: string;
  occurrenceStartDate: string;
  time: string;
  title: string;
  color: string;
  display: 'default' | 'multiDay';
  allDay: boolean;
  showLabel?: boolean;
  indicatorLane?: number;
  continuesBefore?: boolean;
  continuesAfter?: boolean;
};

export type CalendarEvent = {
  id: string;
  calendarId: string;
  title: string;
  startDate: string | Date;
  endDate: string | Date;
  allDay: boolean;
  calendarColor: string;
};

export type CalendarStatus = 'loading' | 'ready' | 'denied' | 'unavailable' | 'error';

function CalendarStatusBanner({ borderStyle, status }: { borderStyle: { borderColor: string }; status: CalendarStatus }) {
  const message = {
    loading: 'Loading calendar events...',
    ready: '',
    denied: 'Calendar access is required to show local events.',
    unavailable: 'Device calendar events are only available in a native development build.',
    error: 'Could not load calendar events.',
  }[status];

  return (
    <ThemedView
      type="backgroundElement"
      style={[
        {
          minHeight: spacing.double * 3,
          justifyContent: 'center',
          paddingHorizontal: spacing.double,
          borderBottomWidth: 1,
        },
        borderStyle,
      ]}>
      <AppText selectable variant="footnote" weight="medium" themeColor="textSecondary">
        {message}
      </AppText>
    </ThemedView>
  );
}

export type AgendaCalendarEventsResult = {
  status: CalendarStatus;
  calendars: Calendar.ExpoCalendar[] | null;
  events: CalendarEvent[] | null;
};

export async function fetchAgendaCalendarEvents(startDate: Date, endDate: Date): Promise<AgendaCalendarEventsResult> {
  if (Platform.OS === 'web') {
    return { status: 'unavailable', calendars: null, events: null };
  }

  try {
    const permission = await Calendar.getCalendarPermissions();

    if (!permission.granted) {
      return { status: 'denied', calendars: null, events: null };
    }

    const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
    const calendarColors = new Map(calendars.map((calendar) => [calendar.id, calendar.color ?? primaryColor]));
    const events = await Calendar.listEvents(calendars, startDate, endDate);

    return {
      status: 'ready',
      calendars,
      events: events.map((event) => ({
        id: event.id,
        calendarId: event.calendarId,
        title: event.title,
        startDate: event.startDate,
        endDate: event.endDate,
        allDay: event.allDay,
        calendarColor: calendarColors.get(event.calendarId) ?? primaryColor,
      })),
    };
  } catch (error) {
    console.warn('Failed to load calendar events', error);
    return { status: 'error', calendars: null, events: null };
  }
}

export function AgendaListHeader({ borderStyle, status }: { borderStyle: { borderColor: string }; status: CalendarStatus }) {
  return status !== 'ready' ? <CalendarStatusBanner borderStyle={borderStyle} status={status} /> : null;
}

export function renderAgendaItem({ item }: LegendListRenderItemProps<AgendaItem>) {
  if (item.type === 'weekHeader') {
    return (
      <ThemedView
        type="backgroundElementOpaque"
        style={{ alignItems: 'center', height: weekHeaderHeight, justifyContent: 'center', position: 'relative' }}>
        <MultiDayDividerIndicator events={item.continuationEvents} />
        <AppText selectable variant="footnote" weight="semibold" themeColor="textSecondary">
          {item.label}
        </AppText>
      </ThemedView>
    );
  }

  return <DayAgendaItem item={item} />;
}

function DayAgendaItem({ item }: { item: Extract<AgendaItem, { type: 'day' }> }) {
  const router = useRouter();
  const theme = useTheme();
  const dateTextStyle = item.isToday ? { color: theme.primary } : item.isWeekend ? { color: theme.textDestructive } : null;

  function openDay() {
    router.push({ pathname: './day', params: { date: item.id } });
  }

  return (
    <ThemedView type={item.isPast ? 'backgroundHistory' : 'background'}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`View events for ${item.weekday}, ${item.id}`}
        onPress={openDay}
        onLongPress={openDay}
        style={{ flexDirection: 'row', alignItems: 'stretch', position: 'relative', paddingLeft: spacing.double }}>
        <MultiDayIndicator events={getMultiDayIndicatorEvents(item.events)} />
        <View pointerEvents="none" style={{ width: spacing.double * 2, alignItems: 'center', paddingVertical: spacing.double, gap: spacing.base }}>
          <AppText variant="caption2" weight="semibold" style={dateTextStyle}>{item.weekday}</AppText>
          <View style={{ width: spacing.double * 2, alignItems: 'center', justifyContent: 'center', marginTop: -spacing.base / 2 }}>
            <AppText variant="title2" weight="semibold" style={[{ fontVariant: ['tabular-nums'], includeFontPadding: false, lineHeight: 22 }, dateTextStyle]}>
              {item.dayNumber}
            </AppText>
          </View>
        </View>
        <View pointerEvents="none" style={{ flex: 1, paddingLeft: spacing.double, paddingRight: spacing.base }}>
          <AgendaEvents events={item.events} />
        </View>
      </Pressable>
    </ThemedView>
  );
}

export function renderAgendaSeparator({ leadingItem, trailingItem }: { leadingItem: AgendaItem; trailingItem?: AgendaItem }, borderColor: string) {
  if (leadingItem.type === 'weekHeader' || trailingItem?.type === 'weekHeader') {
    return null;
  }

  if (leadingItem.type === 'day' && nextDayStartsWeek(leadingItem.id)) {
    return null;
  }

  return <AgendaSeparator color={borderColor} events={leadingItem.type === 'day' ? getMultiDaySeparatorEvents(leadingItem.events) : []} />;
}

function nextDayStartsWeek(dayKey: string) {
  const date = parseDayKey(dayKey);
  return date != null && addDays(date, 1).getDay() === 1;
}

function AgendaSeparator({ color, events = [] }: { color: string; events?: AgendaEvent[] }) {
  return (
    <View collapsable={false} pointerEvents="none" style={[{ height: 1, position: 'relative' }, { backgroundColor: color }]}>
      <MultiDayDividerIndicator events={events} />
    </View>
  );
}

function AgendaEvents({ events }: { events: AgendaEvent[] }) {
  const indicatorEvents = getMultiDayIndicatorEvents(events);
  const visibleEvents = events
    .filter((event) => event.display !== 'multiDay' || event.showLabel)
    .sort((first, second) => Number(indicatorEvents.includes(second)) - Number(indicatorEvents.includes(first)));
  // Align timed event dots with the all-day titles, leaving the same gap after the bars.
  const contentInset = indicatorEvents.length > 0
    ? getMultiDayIndicatorWidth(indicatorEvents) + spacing.base
    : 0;

  return (
    <View pointerEvents="box-none" style={{ minHeight: spacing.double * 2, paddingVertical: spacing.base }}>
      {visibleEvents.map((event) => (
        <AgendaEventRow
          key={event.id}
          event={event}
          inset={indicatorEvents.includes(event) ? (event.indicatorLane ?? 0) * multiDayIndicatorLaneWidth : contentInset}
          titleInset={indicatorEvents.includes(event) ? getMultiDayIndicatorWidth(indicatorEvents) - multiDayIndicatorLineWidth - (event.indicatorLane ?? 0) * multiDayIndicatorLaneWidth : 0}
        />
      ))}
    </View>
  );
}

function MultiDayDividerIndicator({ events }: { events: AgendaEvent[] }) {
  return <MultiDayIndicator events={events} roundedCaps={false} />;
}

function MultiDayIndicator({ events, roundedCaps = true }: { events: AgendaEvent[]; roundedCaps?: boolean }) {
  if (events.length === 0) {
    return null;
  }

  return (
    <View
      pointerEvents="none"
      style={{
        bottom: 0,
        position: 'absolute',
        left: spacing.double * 4,
        top: 0,
        width: getMultiDayIndicatorWidth(events),
      }}>
      <MultiDayIndicatorCanvas events={events} roundedCaps={roundedCaps} />
    </View>
  );
}

function MultiDayIndicatorCanvas({ events, roundedCaps = true }: { events: AgendaEvent[]; roundedCaps?: boolean }) {
  const theme = useTheme();

  return (
    <View pointerEvents="none" style={{ bottom: 0, position: 'absolute', left: 0, top: 0, width: getMultiDayIndicatorWidth(events) }}>
      {[...events].sort((first, second) => (first.indicatorLane ?? 0) - (second.indicatorLane ?? 0)).map((event) => (
        <View
          key={`${event.id}-line`}
          style={{
            ...getMultiDayIndicatorStyle(event, roundedCaps),
            backgroundColor: theme.background,
            borderColor: theme.background,
            borderLeftWidth: 1,
            borderRightWidth: 1,
            borderTopWidth: roundedCaps && !event.continuesBefore ? 1 : 0,
            borderBottomWidth: roundedCaps && !event.continuesAfter ? 1 : 0,
            overflow: 'hidden',
          }}>
          <View style={{
            flex: 1,
            backgroundColor: event.color,
            opacity: 0.22,
            borderTopLeftRadius: roundedCaps && !event.continuesBefore ? multiDayIndicatorLineRadius - 1 : 0,
            borderTopRightRadius: roundedCaps && !event.continuesBefore ? multiDayIndicatorLineRadius - 1 : 0,
            borderBottomLeftRadius: roundedCaps && !event.continuesAfter ? multiDayIndicatorLineRadius - 1 : 0,
            borderBottomRightRadius: roundedCaps && !event.continuesAfter ? multiDayIndicatorLineRadius - 1 : 0,
          }} />
        </View>
      ))}
    </View>
  );
}

function getMultiDayIndicatorEvents(events: AgendaEvent[]) {
  return events.filter((event) => event.display === 'multiDay');
}

function getMultiDaySeparatorEvents(events: AgendaEvent[]) {
  return events.filter((event) => event.display === 'multiDay' && event.continuesAfter);
}

function getMultiDayWeekDividerEvents(events: AgendaEvent[]) {
  return events.filter((event) => event.display === 'multiDay' && event.continuesBefore);
}

function getMultiDayIndicatorWidth(events: AgendaEvent[]) {
  const maxLane = Math.max(0, ...events.map((event) => event.indicatorLane ?? 0));
  return maxLane * multiDayIndicatorLaneWidth + multiDayIndicatorLineWidth;
}

function getMultiDayIndicatorStyle(event: AgendaEvent, roundedCaps: boolean) {
  const lane = event.indicatorLane ?? 0;
  const hasEndCap = roundedCaps && !event.continuesAfter;
  const topRadius = roundedCaps && !event.continuesBefore ? multiDayIndicatorLineRadius : 0;
  const bottomRadius = roundedCaps && !event.continuesAfter ? multiDayIndicatorLineRadius : 0;

  return {
    backgroundColor: event.color,
    borderBottomLeftRadius: bottomRadius,
    borderBottomRightRadius: bottomRadius,
    borderTopLeftRadius: topRadius,
    borderTopRightRadius: topRadius,
    bottom: hasEndCap ? multiDayIndicatorEndInset : 0,
    position: 'absolute' as const,
    left: lane * multiDayIndicatorLaneWidth,
    top: roundedCaps && !event.continuesBefore ? multiDayIndicatorEndInset : 0,
    width: multiDayIndicatorLineWidth,
  };
}

function AgendaEventRow({ event, inset = 0, titleInset = 0 }: { event: AgendaEvent; inset?: number; titleInset?: number }) {
  const theme = useTheme();
  const eventContent =
    event.display === 'multiDay' ? (
      <>
        <View style={[eventDotStyle, { backgroundColor: event.color, borderColor: theme.background }]} />
        <AppText variant="body" style={{ flex: 1, marginLeft: titleInset }}>
          {event.title}
        </AppText>
      </>
    ) : (
      <>
        <View style={[eventDotStyle, { backgroundColor: event.color, borderColor: theme.background }]} />
        <AppText variant="body" themeColor="textSecondary" style={{ fontVariant: ['tabular-nums'] }}>
          {event.time}
        </AppText>
        <AppText variant="body" style={{ flex: 1 }}>
          {event.title}
        </AppText>
      </>
    );

  return (
    <View pointerEvents="box-none" style={{ minHeight: agendaEventRowMinHeight, marginLeft: inset, flexDirection: 'row', alignItems: 'center', gap: spacing.base }}>
      <View
        style={{
          minHeight: agendaEventRowMinHeight,
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.base,
        }}>
        {eventContent}
      </View>
    </View>
  );
}

export function buildAgendaModel(startDate: Date, endDate: Date, events: CalendarEvent[]): AgendaModel {
  const eventsByDay = groupEventsByDay(events, startDate, endDate);
  const items: AgendaItem[] = [];
  const todayDate = startOfDay(new Date());
  const todayKey = toDayKey(todayDate);

  for (let date = new Date(startDate); date < endDate; date = addDays(date, 1)) {
    const dayKey = toDayKey(date);
    const dayEvents = eventsByDay.get(dayKey) ?? [];

    if (dayKey === toDayKey(startDate) || date.getDay() === 1) {
      const weekStart = startOfWeek(date);

      items.push({
        id: `week-${toDayKey(weekStart)}`,
        type: 'weekHeader',
        label: `${formatWeekRange(weekStart)} | W${getIsoWeek(weekStart)}`,
        continuationEvents: getMultiDayWeekDividerEvents(dayEvents),
      });
    }

    items.push(buildDayAgendaItem(date, dayEvents, todayKey));
  }

  return { items };
}

function buildDayAgendaItem(date: Date, events: AgendaEvent[], todayKey: string): Extract<AgendaItem, { type: 'day' }> {
  const dayKey = toDayKey(date);

  return {
    id: dayKey,
    type: 'day',
    dayNumber: String(date.getDate()),
    weekday: weekdayNames[date.getDay()],
    isToday: dayKey === todayKey,
    isPast: dayKey < todayKey,
    isWeekend: date.getDay() === 0,
    events,
  };
}

function groupEventsByDay(events: CalendarEvent[], visibleStartDate: Date, visibleEndDate: Date) {
  const eventsByDay = new Map<string, AgendaEvent[]>();
  const blockEvents = events
    .filter(usesBlockEventStyle)
    .map((event) => {
      const range = getEventDayRange(event);
      return {
        event,
        startDate: range.startDate,
        endDate: range.endDateExclusive,
        lane: 0,
      };
    })
    .sort((first, second) => {
      const startDifference = first.startDate.getTime() - second.startDate.getTime();
      return startDifference === 0 ? first.endDate.getTime() - second.endDate.getTime() : startDifference;
    });

  assignIndicatorLanes(blockEvents);

  for (const { event, startDate, endDate, lane } of blockEvents) {
    const firstVisibleDate = maxDate(startDate, visibleStartDate);
    const lastVisibleDate = minDate(endDate, visibleEndDate);
    const occurrenceId = getCalendarEventOccurrenceId(event);

    for (let date = firstVisibleDate; date < lastVisibleDate; date = addDays(date, 1)) {
      const dayKey = toDayKey(date);
      const dayEvents = eventsByDay.get(dayKey) ?? [];
      dayEvents.push({
        id: `${occurrenceId}-${dayKey}`,
        eventId: event.id,
        occurrenceStartDate: toDate(event.startDate).toISOString(),
        time: '',
        title: event.title,
        color: event.calendarColor,
        display: 'multiDay',
        allDay: event.allDay,
        showLabel: date.getTime() === firstVisibleDate.getTime(),
        indicatorLane: lane,
        continuesBefore: date > startDate,
        continuesAfter: addDays(date, 1) < endDate,
      });
      eventsByDay.set(dayKey, dayEvents);
    }
  }

  for (const event of events) {
    if (usesBlockEventStyle(event)) {
      continue;
    }

    const key = toDayKey(toDate(event.startDate));
    const dayEvents = eventsByDay.get(key) ?? [];
    dayEvents.push({
      id: getCalendarEventOccurrenceId(event),
      eventId: event.id,
      occurrenceStartDate: toDate(event.startDate).toISOString(),
      time: event.allDay ? '' : formatTime(toDate(event.startDate)),
      title: event.title,
      color: event.calendarColor,
      display: 'default',
      allDay: event.allDay,
    });
    eventsByDay.set(key, dayEvents);
  }

  return eventsByDay;
}

function usesBlockEventStyle(event: CalendarEvent) {
  if (event.allDay) {
    return true;
  }

  const startDate = toDate(event.startDate);
  const endDate = toDate(event.endDate);
  const startsAtDayBoundary = startDate.getTime() === startOfDay(startDate).getTime();
  const endsAtDayBoundary = endDate.getTime() === startOfDay(endDate).getTime();
  return startsAtDayBoundary && endsAtDayBoundary && isMultiDayRange(getEventDayRange(event));
}

function assignIndicatorLanes(spans: { startDate: Date; endDate: Date; lane: number }[]) {
  const laneEndDates: Date[] = [];

  for (const span of spans) {
    const reusableLaneIndex = laneEndDates.findIndex((endDate) => endDate <= span.startDate);
    const laneIndex = reusableLaneIndex >= 0 ? reusableLaneIndex : laneEndDates.length;

    span.lane = laneIndex;
    laneEndDates[laneIndex] = span.endDate;
  }
}

export function mergeCalendarEvents(currentEvents: CalendarEvent[], newEvents: CalendarEvent[]) {
  const eventsById = new Map(currentEvents.map((event) => [getCalendarEventOccurrenceId(event), event]));

  for (const event of newEvents) {
    eventsById.set(getCalendarEventOccurrenceId(event), event);
  }

  return Array.from(eventsById.values());
}

function getCalendarEventOccurrenceId(event: CalendarEvent) {
  return `${event.id}-${toDate(event.startDate).toISOString()}`;
}

export function sortCalendarEvents(events: CalendarEvent[]) {
  return [...events].sort((first, second) => toDate(first.startDate).getTime() - toDate(second.startDate).getTime());
}

export function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function startOfWeek(date: Date) {
  const daysSinceMonday = (date.getDay() + 6) % 7;
  return addDays(startOfDay(date), -daysSinceMonday);
}

export function addMonths(date: Date, months: number) {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

function minDate(first: Date, second: Date) {
  return first < second ? first : second;
}

export function maxDate(first: Date, second: Date) {
  return first > second ? first : second;
}

export function toDayKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseDayKey(dayKey: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);

  if (!match) {
    return null;
  }

  const [, year, month, day] = match;
  return new Date(Number(year), Number(month) - 1, Number(day));
}

function formatTime(date: Date) {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

function formatWeekRange(weekStart: Date) {
  const weekEnd = addDays(weekStart, 6);
  const startDay = weekStart.getDate();
  const endDay = weekEnd.getDate();
  const startMonth = weekMonthNames[weekStart.getMonth()];
  const endMonth = weekMonthNames[weekEnd.getMonth()];

  if (weekStart.getMonth() === weekEnd.getMonth()) {
    return `${startDay}-${endDay} ${startMonth}`;
  }

  return `${startDay} ${startMonth} - ${endDay} ${endMonth}`;
}

function getIsoWeek(date: Date) {
  const target = startOfDay(date);
  target.setDate(target.getDate() + 3 - ((target.getDay() + 6) % 7));
  const weekOne = new Date(target.getFullYear(), 0, 4);
  return 1 + Math.round(((target.getTime() - weekOne.getTime()) / 86400000 - 3 + ((weekOne.getDay() + 6) % 7)) / 7);
}

export function withAlphaMultiplier(color: string, multiplier: number) {
  const match = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(color);

  if (!match) {
    return color;
  }

  const [, red, green, blue, alpha] = match;
  const adjustedAlpha = Math.max(0, Math.min(1, Number(alpha) * multiplier));

  return `rgba(${red}, ${green}, ${blue}, ${Math.round(adjustedAlpha * 1000) / 1000})`;
}

export const weekHeaderHeight = 34;
export const dayRowDividerAlphaMultiplier = 0.75;
const weekMonthNames = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const weekdayNames = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const primaryColor = Colors.light.primary;
const eventDotStyle = {
  width: 12,
  height: 12,
  borderRadius: 6,
  borderWidth: 1,
  flexShrink: 0,
  transform: [{ translateY: 1 }],
};
const agendaEventRowMinHeight = 28;
const multiDayIndicatorLineWidth = 12;
const multiDayIndicatorLineRadius = multiDayIndicatorLineWidth / 2;
const multiDayIndicatorLaneWidth = multiDayIndicatorLineWidth + 1;
const multiDayIndicatorEndInset = spacing.base;
