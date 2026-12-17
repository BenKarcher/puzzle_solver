predicate shade_max_set_rows(array[int,int] of var bool: shaded, array[int,int] of var int: digits) =
    forall(r in 1..rows, c1 in 1..cols, c2 in 1..cols where c1 != c2)(
        (shaded[r,c1] /\ not shaded[r,c2]) -> digits[r,c1] >= digits[r,c2]
    );
