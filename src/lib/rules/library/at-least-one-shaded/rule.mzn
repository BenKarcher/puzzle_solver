predicate at_least_one_shaded(array[int,int] of var bool: shaded) =
    exists(r in 1..rows, c in 1..cols)(shaded[r,c]);
