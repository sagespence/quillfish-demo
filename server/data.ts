// Quillfish's fictional public menu and service board.
import { calendarDate } from '../shared/restaurantTime.ts';

export const diets = ['Fish', 'Shellfish', 'Vegetarian', 'Vegan'] as const;

export interface MenuDish {
  name: string;
  description: string;
  price: number;
  diet: typeof diets[number];
}

const dishes = [
  { name: 'Charred mackerel', description: 'Lemon butter, crushed potatoes, pickled shallot', price: 24, diet: 'Fish' },
  { name: 'Ember leeks', description: 'White bean cream, hazelnut, burnt lemon', price: 18, diet: 'Vegan' },
  { name: 'Harbour mussels', description: 'Dry cider, bay leaf, grilled sourdough', price: 22, diet: 'Shellfish' },
  { name: 'Smoked trout toast', description: 'Horseradish cream, dill, cucumber', price: 14, diet: 'Fish' },
  { name: 'Grilled halloumi', description: 'Roast squash, brown butter, pumpkin seeds', price: 17, diet: 'Vegetarian' },
  { name: 'Salted cocoa pot', description: 'Oat cream, olive oil, flaky sea salt', price: 9, diet: 'Vegan' },
] as const satisfies readonly MenuDish[];

export const catchOfDay = dishes[0];
export const menu = dishes;

export const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const services = [
  ['12:00', '19:00'], null, ['17:00', '21:00'], ['17:00', '21:00'],
  ['17:00', '21:00'], ['17:00', '22:00'], ['12:00', '22:00'],
] as const;

export function serviceTimes(date: string): string[] {
  const hours = services[calendarDate(date).getUTCDay()];
  if (!hours) {
    return [];
  }
  const [opens, closes] = hours.map((time) => Number(time.slice(0, 2)));
  return Array.from({ length: (closes - opens) * 2 }, (_, index) => {
    const hour = String(opens + Math.floor(index / 2)).padStart(2, '0');
    return `${hour}:${index % 2 ? '30' : '00'}`;
  });
}

export function hoursRows() {
  return [1, 2, 3, 4, 5, 6, 0].map((day) => {
    const hours = services[day];
    return { day, name: weekdays[day], hours: hours ? hours.join(' to ') : 'Closed' };
  });
}

export type DishName = typeof dishes[number]['name'];

// How the page groups the menu. The type makes every dish take a course.
export const courses = ['From the grill', 'To start and finish'] as const;
export const courseByDish: Record<DishName, typeof courses[number]> = {
  'Charred mackerel': 'From the grill',
  'Ember leeks': 'From the grill',
  'Grilled halloumi': 'From the grill',
  'Harbour mussels': 'To start and finish',
  'Smoked trout toast': 'To start and finish',
  'Salted cocoa pot': 'To start and finish',
};

export const largestParty = 6;

// What the page says about the sample restaurant, kept here so answers can match it.
export const houseNotes = [
  { title: 'The grill', text: 'Mackerel, leeks and halloumi go over the embers.' },
  { title: 'The room', text: 'A small dining room by the water, with tables for one to six.' },
  { title: 'The pot', text: 'Mussels open in dry cider and bay leaf, with grilled sourdough for the rest.' },
] as const;
