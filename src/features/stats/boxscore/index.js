import {
  _renderMatchShotChart,
  _filterMatchShotChart,
  setBoxScoreShotChartViewMode,
  toggleBoxScoreShotChartZonePct,
} from './shot-chart.js';
import {
  backToBoxScoreList,
  resetBoxScoreFilters,
  changeBoxScoreFilter,
  renderBoxScoreList,
  changeBoxScoreMatch,
} from './list.js';
import {
  renderBoxScore,
  switchBoxScoreTab,
  setPlayerNumber,
  exportBoxScoreCSV,
} from './detail.js';

Object.assign(window, {
  renderBoxScore,
  switchBoxScoreTab,
  _renderMatchShotChart,
  _filterMatchShotChart,
  setBoxScoreShotChartViewMode,
  toggleBoxScoreShotChartZonePct,
  setPlayerNumber,
  backToBoxScoreList,
  resetBoxScoreFilters,
  changeBoxScoreFilter,
  renderBoxScoreList,
  changeBoxScoreMatch,
  exportBoxScoreCSV,
});

export { renderBoxScore };
