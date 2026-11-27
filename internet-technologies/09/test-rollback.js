const Database = require('better-sqlite3');
const db = new Database('data.db');
db.pragma('foreign_keys = ON');

// Проверка наличия складов в базе
const check = db.prepare('SELECT COUNT(*) as count FROM inventories').get();
if (check.count === 0) {
  console.log('ОШИБКА: База данных пуста. Сначала запустите сервер (npm start), чтобы создались таблицы и тестовые склады.');
  process.exit(0);
}

// Вывод остатков
function printBalances(label) {
  const rows = db.prepare('SELECT name, quantity FROM inventories WHERE id IN (1, 2)').all();
  console.log(`\n=== ${label} ===`);
  rows.forEach(row => {
    console.log(`${row.name}: ${row.quantity} шт.`);
  });
}

printBalances('ДО ТРАНЗАКЦИИ');

// Создаем транзакцию, которая должна упасть
const failingTx = db.transaction(() => {
  // Шаг 1: Уменьшаем количество на Складе А (id=1) на 2 штуки
  db.prepare('UPDATE inventories SET quantity = quantity - 2 WHERE id = 1').run();
  console.log('\n[Внутри транзакции] Первый UPDATE выполнен (минус 2 со Склада A).');
  
  // Шаг 2: Имитируем сбой
  throw new Error('ИМИТАЦИЯ СБОЯ (Следующий шаг не выполнился)');
});

try {
  failingTx();
} catch (e) {
  console.log(`[Ошибка] Поймано исключение: ${e.message}`);
}

printBalances('ПОСЛЕ ОШИБКИ');

console.log('\nВывод: Если остатки Склада A совпадают с блоком "ДО ТРАНЗАКЦИИ", значит ROLLBACK сработал правильно, и база откатилась в исходное состояние.');