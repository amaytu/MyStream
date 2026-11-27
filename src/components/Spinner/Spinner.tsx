// Copyright (C) 2026 MyStream contributors — GPL-2.0

import React from 'react';
import classNames from 'classnames';
import styles from './Spinner.less';

type Props = {
    className?: string,
    size?: 'small' | 'large',
    label?: string,
};

// Loading circular: um arco que gira. Só "transform" anima (barato na TV fraca).
const Spinner = ({ className, size = 'large', label = 'Carregando' }: Props) => (
    <div className={classNames(className, styles['spinner'], styles[size])} role={'status'} aria-label={label} />
);

export default Spinner;
