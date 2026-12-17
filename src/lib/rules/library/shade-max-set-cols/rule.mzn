predicate shade_max_set_cols(array[int,int] of var bool: shaded, array[int,int] of var int: digits) =
    forall(c in 1..cols, r1 in 1..rows, r2 in 1..rows where r1 != r2)(
        (shaded[r1,c] /\ not shaded[r2,c]) -> digits[r1,c] >= digits[r2,c]
    );
