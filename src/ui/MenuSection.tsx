// The menu page: the full menu in two courses, each dish with its print.
import { catchOfDay, courseByDish, courses, menu } from '../../server/data.ts';
import { dishPrints } from './DishPrints.tsx';
import type { OpenChat } from './openChat.ts';

/** Takes a diet; returns the dishes marked with it, as said in a sentence. */
function marked(diet: typeof menu[number]['diet']): string {
  return new Intl.ListFormat('en-US').format(menu.filter((dish) => dish.diet === diet).map((dish) => dish.name));
}

/** Takes the chat opener; returns the menu page. */
export function MenuSection({ openChat }: { openChat: OpenChat }) {
  return (
    <section className="menu page-width" aria-labelledby="menu-heading">
      <div className="section-heading">
        <h1 id="menu-heading" tabIndex={-1}>The menu</h1>
        <p>Prices in US dollars. Vegan: {marked('Vegan')}. Vegetarian: {marked('Vegetarian')}.</p>
        <button type="button" className="button-line" aria-haspopup="dialog"
          onClick={(event) => openChat(event, 'What vegan dishes do you have?')}>
          Ask what is vegan
        </button>
      </div>
      {courses.map((course) => (
        <div className="course" key={course}>
          <h2>{course}</h2>
          <ul className="dishes">
            {menu.filter((dish) => courseByDish[dish.name] === course).map((dish) => {
              const DishPrint = dishPrints[dish.name];
              return (
                <li key={dish.name}>
                  <div className="plate"><DishPrint /></div>
                  <div className="dish">
                    <div className="dish-title">
                      <h3>{dish.name}</h3>
                      <span className="price">${dish.price}</span>
                    </div>
                    <p>{dish.description}</p>
                    <p className="tags">
                      <span>{dish.diet}</span>
                      {dish.name === catchOfDay.name && <span className="tag-catch">Today's catch</span>}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
