import './style.css';
import { preloadVehicleModel } from './assets/AssetFactory';
import { Game } from './core/Game';

async function bootstrap(): Promise<void> {
  await preloadVehicleModel();
  const game = new Game(document.body);
  game.start();
}

void bootstrap();
