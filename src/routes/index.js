// Copyright (C) 2017-2023 Smart code 203358507

const Board = require('./Board');
const Discover = require('./Discover');
const Library = require('./Library');
const { default: Details } = require('./Details');
const NotFound = require('./NotFound');
const Search = require('./Search');
const Player = require('./Player');
const { default: Themes } = require('./Themes');
const { default: MyStreamSettings } = require('./MyStreamSettings');

module.exports = {
    Board,
    Discover,
    Library,
    Details,
    NotFound,
    Search,
    Player,
    Themes,
    MyStreamSettings
};
