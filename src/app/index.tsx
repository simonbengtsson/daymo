import AddIcon from '@expo/material-symbols/add.xml';
import CalendarIcon from '@expo/material-symbols/calendar_month.xml';
import MoreHorizIcon from '@expo/material-symbols/more_horiz.xml';
import { BottomSheet, Column, RNHostView } from '@expo/ui';
import { DropdownMenu, DropdownMenuItem, HorizontalFloatingToolbar, Host, Icon, IconButton, Text as ComposeText } from '@expo/ui/jetpack-compose';
import { fillMaxWidth, height } from '@expo/ui/jetpack-compose/modifiers';
import { frame } from '@expo/ui/swift-ui/modifiers';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import { Ionicons } from '@react-native-vector-icons/ionicons';
import * as Calendar from 'expo-calendar';
import * as Linking from 'expo-linking';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePostHog } from 'posthog-react-native';

import {
  type AgendaItem,
  AgendaListHeader,
  addMonths,
  buildAgendaModel,
  type CalendarEvent,
  type CalendarStatus,
  dayRowDividerAlphaMultiplier,
  fetchAgendaCalendarEvents,
  maxDate,
  mergeCalendarEvents,
  parseDayKey,
  renderAgendaItem,
  renderAgendaSeparator,
  sortCalendarEvents,
  startOfMonth,
  toDayKey,
  weekHeaderHeight,
  withAlphaMultiplier,
} from '@/components/agenda';
import { AppText } from '@/components/app-text';
import spacing from '@/components/spacer';
import { ThemedView } from '@/components/themed-view';
import { useTheme } from '@/hooks/use-theme';
import { addDays, startOfDay } from '@/lib/calendar-event-range';
import { includesCalendar, selectCalendarSet, useCalendarSets } from '@/lib/calendar-sets';
import { useHiddenCalendarIds } from '@/lib/calendar-visibility';


type DateNavigationItem = {
  id: string;
  primaryLabel: string;
  secondaryLabel: string;
  targetIndex: number;
};

type DateNavigationItemLayout = {
  width: number;
  x: number;
};

const initialCalendarWindowMonths = 12;
const calendarWindowChunkDays = 120;
const initialToday = startOfDay(new Date());
const initialCalendarWindowEnd = addMonths(initialToday, initialCalendarWindowMonths);

export default function Index() {
  const agendaListRef = useRef<LegendListRef>(null);
  const router = useRouter();
  const posthog = usePostHog();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const hiddenCalendarIds = useHiddenCalendarIds();
  const { sets: calendarSets, activeId: activeCalendarSetId } = useCalendarSets();
  const [isMoreMenuExpanded, setIsMoreMenuExpanded] = useState(false);
  const [isCalendarSetSheetPresented, setIsCalendarSetSheetPresented] = useState(false);
  const [calendarSheetContentHeight, setCalendarSheetContentHeight] = useState(1);
  const [deviceCalendars, setDeviceCalendars] = useState<Calendar.ExpoCalendar[] | null>(null);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [calendarWindowStart, setCalendarWindowStart] = useState(initialToday);
  const calendarRevisionRef = useRef(0);
  const [calendarWindowEnd, setCalendarWindowEnd] = useState(initialCalendarWindowEnd);
  const [calendarStatus, setCalendarStatus] = useState<CalendarStatus>('loading');
  const [selectedNavigationId, setSelectedNavigationId] = useState(() => getDateNavigationId(initialToday));
  const isLoadingMoreRef = useRef(false);
  const pendingNavigationIdRef = useRef<string | null>(null);

  const moreActions = [
    { label: 'Privacy Policy', onPress: openPrivacyPolicy },
    { label: 'View History', onPress: () => router.push('/history') },
    { label: 'Calendars', onPress: () => router.push('/calendars') },
    { label: 'About Daymo', onPress: () => {
      void Linking.openURL('https://daymo.flown.io/').catch((error) => {
        console.warn('Failed to open About Daymo', error);
      });
    } },
  ];

  const loadCalendarEvents = useCallback(async (startDate: Date, endDate: Date) => {
    const result = await fetchAgendaCalendarEvents(startDate, endDate);
    setCalendarStatus(result.status);
    if (result.calendars != null) {
      setDeviceCalendars(result.calendars);
    }
    if (result.events != null) {
      posthog.capture('events_loaded', { event_count: result.events.length });
    }
    return result.events;
  }, [posthog]);

  const refreshCalendarEvents = useCallback(async () => {
    const today = startOfDay(new Date());
    if (today.getTime() !== calendarWindowStart.getTime()) {
      // The day rolled over while the app was open; the window change triggers a new refresh.
      calendarRevisionRef.current += 1;
      setCalendarWindowStart(today);
      setCalendarWindowEnd((currentEnd) => maxDate(currentEnd, addMonths(today, initialCalendarWindowMonths)));
      return;
    }

    const revision = calendarRevisionRef.current;
    const events = await loadCalendarEvents(calendarWindowStart, calendarWindowEnd);
    if (events != null && revision === calendarRevisionRef.current) {
      setCalendarEvents(sortCalendarEvents(events));
    }
  }, [calendarWindowStart, calendarWindowEnd, loadCalendarEvents]);

  useFocusEffect(
    useCallback(() => {
      refreshCalendarEvents();
    }, [refreshCalendarEvents])
  );

  useEffect(() => {
    const appStateSubscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        refreshCalendarEvents();
      }
    });

    return () => {
      appStateSubscription.remove();
    };
  }, [refreshCalendarEvents]);

  const agendaModel = useMemo(
    () => buildAgendaModel(calendarWindowStart, calendarWindowEnd, calendarEvents.filter((event) =>
      !hiddenCalendarIds.has(event.calendarId)
    )),
    [calendarEvents, calendarWindowStart, calendarWindowEnd, hiddenCalendarIds]
  );
  const stickyWeekHeaderIndices = useMemo(
    () => agendaModel.items.flatMap((item, index) => item.type === 'weekHeader' ? [index] : []),
    [agendaModel.items]
  );
  const dateNavigationItems = useMemo(
    () => buildDateNavigationItems(calendarWindowStart, calendarWindowEnd, agendaModel.items),
    [agendaModel.items, calendarWindowStart, calendarWindowEnd]
  );
  const themedBorderStyle = { borderColor: theme.border };
  const dayRowDividerColor = withAlphaMultiplier(theme.border, dayRowDividerAlphaMultiplier);
  const renderThemedAgendaSeparator = useCallback(
    ({ leadingItem, trailingItem }: { leadingItem: AgendaItem; trailingItem?: AgendaItem }) =>
      renderAgendaSeparator({ leadingItem, trailingItem }, dayRowDividerColor),
    [dayRowDividerColor]
  );
  const updateSelectedNavigationItem = useCallback(({ index, item }: { index: number; item: AgendaItem }) => {
    const visibleDate = getAgendaItemNavigationDate(agendaModel.items, index, item);

    if (visibleDate == null) {
      return;
    }

    const nextNavigationId = getDateNavigationId(visibleDate);
    const pendingNavigationId = pendingNavigationIdRef.current;

    if (pendingNavigationId != null && pendingNavigationId !== nextNavigationId) {
      return;
    }

    pendingNavigationIdRef.current = null;
    setSelectedNavigationId((currentNavigationId) => (currentNavigationId === nextNavigationId ? currentNavigationId : nextNavigationId));
  }, [agendaModel.items]);

  async function loadMoreFutureDays() {
    if (isLoadingMoreRef.current || calendarStatus === 'loading') {
      return;
    }

    isLoadingMoreRef.current = true;

    const nextWindowEnd = addDays(calendarWindowEnd, calendarWindowChunkDays);
    const newEvents = await loadCalendarEvents(calendarWindowEnd, nextWindowEnd);

    if (newEvents != null) {
      calendarRevisionRef.current += 1;
      setCalendarEvents((currentEvents) => sortCalendarEvents(mergeCalendarEvents(currentEvents, newEvents)));
      setCalendarWindowEnd(nextWindowEnd);
    }
    isLoadingMoreRef.current = false;
  }

  function scrollToToday() {
    pendingNavigationIdRef.current = getDateNavigationId(calendarWindowStart);
    setSelectedNavigationId(getDateNavigationId(calendarWindowStart));
    void agendaListRef.current?.scrollToOffset({ offset: 0, animated: true });
  }

  function navigateToDateRange(item: DateNavigationItem) {
    pendingNavigationIdRef.current = item.id;
    setSelectedNavigationId(item.id);
    void agendaListRef.current?.scrollToIndex({
      index: item.targetIndex,
      animated: true,
      viewOffset: weekHeaderHeight,
    });
  }

  function clearPendingNavigation() {
    pendingNavigationIdRef.current = null;
  }

  function openPrivacyPolicy() {
    void Linking.openURL(privacyPolicyUrl).catch((error) => {
      console.warn('Failed to open privacy policy', error);
    });
  }

  return (
    <>
      <ThemedView style={{ flex: 1 }}>
        <DateNavigationHeader
          selectedNavigationId={selectedNavigationId}
          topInset={insets.top}
          items={dateNavigationItems}
          onEndReached={loadMoreFutureDays}
          onItemPress={navigateToDateRange}
        />
        <LegendList
          ref={agendaListRef}
          data={agendaModel.items}
          ItemSeparatorComponent={renderThemedAgendaSeparator}
          ListHeaderComponent={<AgendaListHeader borderStyle={themedBorderStyle} status={calendarStatus} />}
          renderItem={renderAgendaItem}
          keyExtractor={(item) => item.id}
          stickyHeaderIndices={stickyWeekHeaderIndices}
          recycleItems
          onFirstVisibleItemChanged={updateSelectedNavigationItem}
          onMomentumScrollEnd={clearPendingNavigation}
          onScrollBeginDrag={clearPendingNavigation}
          bounces={Platform.OS === 'ios'}
          alwaysBounceVertical={Platform.OS === 'ios'}
          overScrollMode="never"
          scrollEventThrottle={16}
          onEndReached={loadMoreFutureDays}
          onEndReachedThreshold={0.6}
          showsVerticalScrollIndicator={false}
          estimatedItemSize={96}
          style={{ flex: 1, backgroundColor: theme.background }}
        />
      </ThemedView>
      <BottomSheet
        isPresented={isCalendarSetSheetPresented}
        onDismiss={() => setIsCalendarSetSheetPresented(false)}
        containerColor={theme.background}
        testID="calendar-set-sheet">
        <Column
          style={{ height: calendarSheetContentHeight }}
          modifiers={Platform.OS === 'ios'
            ? [frame({ maxWidth: Infinity, height: calendarSheetContentHeight })]
            : [fillMaxWidth()]}>
          <RNHostView>
            <View
              onLayout={(event) => setCalendarSheetContentHeight(Math.ceil(event.nativeEvent.layout.height))}
              style={{ width: '100%', flexShrink: 0, paddingTop: spacing.base }}>
              <AppText variant="title2" weight="semibold" accessibilityRole="header" style={{ marginBottom: spacing.base }}>
                Calendar Sets
              </AppText>
              <View>
              {calendarSets.map((set) => {
                const selectedCalendars = deviceCalendars?.filter((calendar) => includesCalendar(set, calendar.id));
                return (
              <View key={set.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View pointerEvents="none" style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 1, backgroundColor: theme.border }} />
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: set.id === activeCalendarSetId }}
                  onPress={() => {
                    try {
                      selectCalendarSet(set.id);
                      setIsCalendarSetSheetPresented(false);
                    } catch (error) {
                      console.warn('Failed to select calendar set', error);
                      Alert.alert('Could not select calendar set', 'Please try again.');
                    }
                  }}
                  style={({ pressed }) => ({ flex: 1, minHeight: 68, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: spacing.base, opacity: pressed ? 0.72 : 1 })}>
                  <View style={{ width: 22, alignItems: 'center' }}>
                    {set.id === activeCalendarSetId ? <Ionicons name="checkmark" size={18} color={theme.primary} /> : null}
                  </View>
                  <View style={{ flex: 1, gap: 4 }}>
                    <AppText weight={set.id === activeCalendarSetId ? 'semibold' : 'regular'}>{set.name}</AppText>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                      {selectedCalendars && selectedCalendars.length > 0 ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                          {selectedCalendars.slice(0, 6).map((calendar) => (
                            <View key={calendar.id} style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: calendar.color ?? theme.primary }} />
                          ))}
                          {selectedCalendars.length > 6 ? (
                            <AppText variant="caption2" themeColor="textSecondary">+{selectedCalendars.length - 6}</AppText>
                          ) : null}
                        </View>
                      ) : null}
                      <AppText variant="footnote" themeColor="textSecondary">
                        {selectedCalendars ? `${selectedCalendars.length} ${selectedCalendars.length === 1 ? 'calendar' : 'calendars'}` : 'Loading calendars…'}
                      </AppText>
                    </View>
                  </View>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${set.name}`}
                  onPress={() => {
                    setIsCalendarSetSheetPresented(false);
                    router.push({ pathname: '/calendar-set', params: { id: set.id } });
                  }}
                  style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.72 : 1 })}>
                  <Ionicons name="pencil-outline" size={18} color={theme.textSecondary} />
                </Pressable>
              </View>
              );
              })}
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setIsCalendarSetSheetPresented(false);
                  router.push('/calendar-set');
                }}
                style={({ pressed }) => ({ minHeight: 56, paddingVertical: spacing.base, flexDirection: 'row', alignItems: 'center', gap: spacing.base, opacity: pressed ? 0.72 : 1 })}>
                <Ionicons name="add" size={22} color={theme.primary} />
                <AppText style={{ flexShrink: 1, color: theme.primary }}>New Calendar Set</AppText>
              </Pressable>
              </View>
            </View>
          </RNHostView>
        </Column>
      </BottomSheet>
      <Stack.Screen
        options={{
          headerShown: false,
        }}
      />
      {Platform.OS === 'android' ? (
        <View
          pointerEvents="box-none"
          style={{
            bottom: 0,
            paddingBottom: insets.bottom,
            left: spacing.base,
            right: spacing.base,
            position: 'absolute',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}>
          <Host matchContents>
            <HorizontalFloatingToolbar modifiers={[height(64)]}>
              <RNHostView matchContents>
                <ToolbarTextButton label="Today" onPress={scrollToToday} />
              </RNHostView>
              <IconButton onClick={() => { posthog.capture('new_event_opened'); router.push('/new-event'); }}>
                <Icon source={AddIcon} size={24} tint={theme.text} contentDescription="Add event" />
              </IconButton>
              <IconButton onClick={() => setIsCalendarSetSheetPresented(true)}>
                <Icon source={CalendarIcon} size={24} tint={theme.text} contentDescription="Calendar sets" />
              </IconButton>
            </HorizontalFloatingToolbar>
          </Host>
          <Host matchContents>
            <HorizontalFloatingToolbar modifiers={[height(64)]}>
              <DropdownMenu expanded={isMoreMenuExpanded} onDismissRequest={() => setIsMoreMenuExpanded(false)}>
                <DropdownMenu.Trigger>
                  <IconButton onClick={() => setIsMoreMenuExpanded(true)}>
                    <Icon source={MoreHorizIcon} size={24} tint={theme.text} contentDescription="More options" />
                  </IconButton>
                </DropdownMenu.Trigger>
                <DropdownMenu.Items>
                  {moreActions.map((action) => (
                    <DropdownMenuItem key={action.label} onClick={() => { setIsMoreMenuExpanded(false); action.onPress(); }}>
                      <DropdownMenuItem.Text><ComposeText>{action.label}</ComposeText></DropdownMenuItem.Text>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenu.Items>
              </DropdownMenu>
            </HorizontalFloatingToolbar>
          </Host>
        </View>
      ) : (
        <Stack.Toolbar>
          <Stack.Toolbar.Button accessibilityLabel="Today" onPress={scrollToToday}>
            Today
          </Stack.Toolbar.Button>
          <Stack.Toolbar.Button
            accessibilityLabel="Add event"
            icon="plus"
            onPress={() => { posthog.capture('new_event_opened'); router.push('/new-event'); }}
          />
          <Stack.Toolbar.Button
            accessibilityLabel="Calendar sets"
            icon="calendar"
            onPress={() => setIsCalendarSetSheetPresented(true)}
          />
          <Stack.Toolbar.Spacer />
          <Stack.Toolbar.Menu accessibilityLabel="More options" icon="ellipsis" separateBackground>
            {moreActions.map((action) => (
              <Stack.Toolbar.MenuAction key={action.label} onPress={action.onPress}>
                {action.label}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
        </Stack.Toolbar>
      )}
    </>
  );
}

function ToolbarTextButton({
  accessibilityLabel,
  label,
  onPress,
}: {
  accessibilityLabel?: string;
  label: string;
  onPress: () => void;
}) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      hitSlop={spacing.base}
      onPress={onPress}
      style={({ pressed }) => [
        {
          alignItems: 'center',
          borderRadius: 20,
          justifyContent: 'center',
          minHeight: 40,
          minWidth: 72,
          opacity: pressed ? 0.72 : 1,
          paddingHorizontal: spacing.double,
        },
        { backgroundColor: withOpacity(theme.primary, 0.12) },
      ]}>
      <AppText
        variant="subheadline"
        weight="semibold"
        style={{ color: theme.primary, includeFontPadding: false }}>
        {label}
      </AppText>
    </Pressable>
  );
}

function DateNavigationHeader({
  selectedNavigationId,
  topInset,
  items,
  onEndReached,
  onItemPress,
}: {
  selectedNavigationId: string;
  topInset: number;
  items: DateNavigationItem[];
  onEndReached: () => void;
  onItemPress: (item: DateNavigationItem) => void;
}) {
  const theme = useTheme();
  const scrollViewRef = useRef<ScrollView>(null);
  const contentWidthRef = useRef(0);
  const itemLayoutsRef = useRef(new Map<string, DateNavigationItemLayout>());
  const lastAutoScrolledNavigationIdRef = useRef<string | null>(null);
  const scrollXRef = useRef(0);
  const viewportWidthRef = useRef(0);
  const [layoutVersion, setLayoutVersion] = useState(0);

  useEffect(() => {
    if (lastAutoScrolledNavigationIdRef.current === selectedNavigationId) {
      return;
    }

    const selectedItemLayout = itemLayoutsRef.current.get(selectedNavigationId);
    const viewportWidth = viewportWidthRef.current;

    if (selectedItemLayout == null || viewportWidth <= 0) {
      return;
    }

    const visibleStart = scrollXRef.current + dateNavigationAutoScrollInset;
    const visibleEnd = scrollXRef.current + viewportWidth - dateNavigationAutoScrollInset;
    const selectedItemStart = selectedItemLayout.x;
    const selectedItemEnd = selectedItemLayout.x + selectedItemLayout.width;

    lastAutoScrolledNavigationIdRef.current = selectedNavigationId;

    if (selectedItemStart >= visibleStart && selectedItemEnd <= visibleEnd) {
      return;
    }

    const centeredOffset = Math.max(0, selectedItemStart - (viewportWidth - selectedItemLayout.width) / 2);
    scrollXRef.current = centeredOffset;
    scrollViewRef.current?.scrollTo({ x: centeredOffset, animated: true });
  }, [layoutVersion, selectedNavigationId]);

  function updateNavigationViewport(event: LayoutChangeEvent) {
    viewportWidthRef.current = event.nativeEvent.layout.width;
    setLayoutVersion((currentVersion) => currentVersion + 1);
    loadMoreNavigationItemsIfNeeded();
  }

  function updateNavigationScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    scrollXRef.current = event.nativeEvent.contentOffset.x;
    loadMoreNavigationItemsIfNeeded();
  }

  function updateNavigationContentSize(width: number) {
    contentWidthRef.current = width;
    loadMoreNavigationItemsIfNeeded();
  }

  function updateItemLayout(itemId: string, event: LayoutChangeEvent) {
    const { width, x } = event.nativeEvent.layout;
    const currentLayout = itemLayoutsRef.current.get(itemId);

    if (currentLayout?.width === width && currentLayout.x === x) {
      return;
    }

    itemLayoutsRef.current.set(itemId, { width, x });
    setLayoutVersion((currentVersion) => currentVersion + 1);
  }

  function loadMoreNavigationItemsIfNeeded() {
    const viewportWidth = viewportWidthRef.current;
    const contentWidth = contentWidthRef.current;

    if (viewportWidth <= 0 || contentWidth <= 0) {
      return;
    }

    const remainingScrollDistance = contentWidth - viewportWidth - scrollXRef.current;

    if (remainingScrollDistance <= dateNavigationEndReachedThreshold) {
      onEndReached();
    }
  }

  return (
    <ThemedView
      style={[
        {
          borderBottomWidth: 1,
          height: topInset + dateNavigationContentHeight,
          paddingTop: topInset,
        },
        { borderBottomColor: theme.border },
      ]}>
      <ScrollView
        ref={scrollViewRef}
        bounces={false}
        directionalLockEnabled
        horizontal
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        contentContainerStyle={{
          alignItems: 'center',
          gap: spacing.base,
          minHeight: dateNavigationContentHeight,
          paddingHorizontal: spacing.double,
        }}
        onContentSizeChange={updateNavigationContentSize}
        onLayout={updateNavigationViewport}
        onScroll={updateNavigationScroll}
        scrollEventThrottle={16}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}>
        {items.map((item) => {
          const isSelected = item.id === selectedNavigationId;
          const accessibilityLabel = `${item.primaryLabel} ${item.secondaryLabel}`;

          return (
            <Pressable
              key={item.id}
              accessibilityLabel={accessibilityLabel}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              hitSlop={spacing.base}
              onLayout={(event) => updateItemLayout(item.id, event)}
              onPress={() => onItemPress(item)}
              style={({ pressed }) => [
                {
                  alignItems: 'center',
                  backgroundColor: isSelected ? withOpacity(theme.primary, 0.14) : theme.backgroundElement,
                  borderColor: isSelected ? theme.primary : 'transparent',
                  borderRadius: 21,
                  borderWidth: 1,
                  height: 42,
                  justifyContent: 'center',
                  minWidth: 58,
                  opacity: pressed ? 0.72 : 1,
                  paddingHorizontal: spacing.double,
                },
              ]}>
              <AppText
                variant="subheadline"
                weight="semibold"
                style={[{ fontVariant: ['tabular-nums'] }, isSelected ? { color: theme.primary } : null]}>
                {item.primaryLabel}
              </AppText>
              <AppText variant="caption2" weight="medium" themeColor="textSecondary" style={{ fontVariant: ['tabular-nums'] }}>
                {item.secondaryLabel}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>
    </ThemedView>
  );
}

function buildDateNavigationItems(startDate: Date, endDate: Date, agendaItems: AgendaItem[]): DateNavigationItem[] {
  const itemIndexById = new Map(agendaItems.map((item, index) => [item.id, index]));
  const items: DateNavigationItem[] = [];

  for (let monthStart = startOfMonth(startDate); monthStart < endDate; monthStart = addMonths(monthStart, 1)) {
    const firstVisibleDate = maxDate(monthStart, startDate);
    const targetIndex = itemIndexById.get(toDayKey(firstVisibleDate));

    if (targetIndex == null) {
      continue;
    }

    items.push({
      id: `month-${toMonthKey(monthStart)}`,
      primaryLabel: shortMonthNames[monthStart.getMonth()],
      secondaryLabel: String(monthStart.getFullYear()),
      targetIndex,
    });
  }

  return items;
}

function getAgendaItemNavigationDate(agendaItems: AgendaItem[], index: number, item: AgendaItem) {
  if (item.type === 'day') {
    return parseDayKey(item.id);
  }

  for (let itemIndex = index + 1; itemIndex < agendaItems.length; itemIndex++) {
    const nextItem = agendaItems[itemIndex];

    if (nextItem.type === 'day') {
      return parseDayKey(nextItem.id);
    }
  }

  return null;
}

function toMonthKey(date: Date) {
  const monthStart = startOfMonth(date);
  const year = monthStart.getFullYear();
  const month = String(monthStart.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function getDateNavigationId(date: Date) {
  return `month-${toMonthKey(date)}`;
}

function withOpacity(hexColor: string, opacity: number) {
  const red = Number.parseInt(hexColor.slice(1, 3), 16);
  const green = Number.parseInt(hexColor.slice(3, 5), 16);
  const blue = Number.parseInt(hexColor.slice(5, 7), 16);

  return `rgba(${red}, ${green}, ${blue}, ${opacity})`;
}

const shortMonthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const privacyPolicyUrl = 'https://flown.io/privacypolicy';
const dateNavigationAutoScrollInset = spacing.double;
const dateNavigationContentHeight = 58;
const dateNavigationEndReachedThreshold = spacing.double * 8;
